import Foundation
import IOBluetooth

// RFCOMM-only bridge for Pixoo Max.
// Unpairs device to clear serial port driver, then opens RFCOMM directly.
// Serves a Unix socket for Node.js — dumb pipe, just forwards bytes.

let socketPath = "/tmp/pixoo-bridge.sock"
let serialPath = "/dev/cu.Pixoo-Max"
let statusFile = "/tmp/pixoo-bridge-status"
let address = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "11:75:58:18:BA:81"

// Find blueutil
let bleutilPath: String = {
    for path in ["/opt/homebrew/bin/blueutil", "/usr/local/bin/blueutil"] {
        if FileManager.default.fileExists(atPath: path) { return path }
    }
    // Try which
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/bin/which")
    task.arguments = ["blueutil"]
    let pipe = Pipe()
    task.standardOutput = pipe
    try? task.run()
    task.waitUntilExit()
    let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if !out.isEmpty { return out }
    return "/opt/homebrew/bin/blueutil" // fallback
}()

func log(_ msg: String) {
    let line = "[\(Date())] \(msg)"
    FileHandle.standardError.write((line + "\n").data(using: .utf8)!)
    let logPath = NSHomeDirectory() + "/projects/pixoo-max/bridge.log"
    if let fh = FileHandle(forWritingAtPath: logPath) {
        fh.seekToEndOfFile()
        fh.write((line + "\n").data(using: .utf8)!)
        fh.closeFile()
    } else {
        FileManager.default.createFile(atPath: logPath, contents: (line + "\n").data(using: .utf8))
    }
}

func writeStatus(_ status: String) {
    try? status.write(toFile: statusFile, atomically: true, encoding: .utf8)
}

class Bridge: NSObject, IOBluetoothRFCOMMChannelDelegate {
    var rfcommChannel: IOBluetoothRFCOMMChannel?
    var device: IOBluetoothDevice?
    var serverFd: Int32 = -1
    var clientFd: Int32 = -1
    var rfcommReady = false

    func start() {
        writeStatus("STARTING")

        // Step 1: Create Unix socket FIRST (so Node.js can connect and wait)
        unlink(socketPath)
        serverFd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard serverFd >= 0 else {
            log("Socket create failed")
            writeStatus("ERROR: socket failed")
            exit(1)
        }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let pathSize = MemoryLayout.size(ofValue: addr.sun_path)
        socketPath.withCString { ptr in
            withUnsafeMutablePointer(to: &addr.sun_path) {
                $0.withMemoryRebound(to: CChar.self, capacity: pathSize) { dest in
                    _ = strncpy(dest, ptr, pathSize - 1)
                }
            }
        }

        let bindResult = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                bind(serverFd, sockPtr, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }

        guard bindResult == 0 else {
            log("Bind failed: errno=\(errno)")
            writeStatus("ERROR: bind failed")
            exit(1)
        }

        listen(serverFd, 1)
        log("Socket listening at \(socketPath)")

        // Step 2: Connect to device via RFCOMM (with retries)
        connectWithRetry(maxAttempts: 3)

        // Step 3: Accept client connections (on background thread so main RunLoop stays alive)
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.acceptLoop()
        }
    }

    func connectWithRetry(maxAttempts: Int = 3) {
        for attempt in 1...maxAttempts {
            log("Connection attempt \(attempt)/\(maxAttempts)")

            // Unpair to clear serial port driver
            log("Unpairing device...")
            let task = Process()
            task.executableURL = URL(fileURLWithPath: bleutilPath)
            task.arguments = ["--unpair", address]
            try? task.run()
            task.waitUntilExit()
            log("Unpair exit: \(task.terminationStatus)")

            // Wait for serial port to disappear
            Thread.sleep(forTimeInterval: 2)

            // Verify serial port is gone
            if FileManager.default.fileExists(atPath: serialPath) {
                log("Serial port still exists after unpair, retrying...")
                Thread.sleep(forTimeInterval: Double(attempt) * 2.0)
                continue
            }

            // Fresh device handle
            guard let dev = IOBluetoothDevice(addressString: address) else {
                log("Cannot create device handle")
                continue
            }

            // ACL connect
            log("ACL connection...")
            let aclResult = dev.openConnection(nil, withPageTimeout: 15000, authenticationRequired: false)
            log("ACL result: \(aclResult)")
            Thread.sleep(forTimeInterval: 2)

            guard dev.isConnected() else {
                log("ACL failed")
                continue
            }
            log("ACL connected")

            // SDP query (required for IOBluetooth to set up RFCOMM)
            log("SDP query...")
            dev.performSDPQuery(nil)
            Thread.sleep(forTimeInterval: 3)

            // Check if serial port appeared during ACL/SDP (pairing race)
            if FileManager.default.fileExists(atPath: serialPath) {
                log("Serial port appeared during connection, retrying...")
                dev.closeConnection()
                Thread.sleep(forTimeInterval: Double(attempt) * 2.0)
                continue
            }

            // Open RFCOMM channel 1
            log("Opening RFCOMM channel 1...")
            var channel: IOBluetoothRFCOMMChannel?
            let rfResult = dev.openRFCOMMChannelSync(&channel, withChannelID: 1, delegate: self)
            log("RFCOMM result: \(rfResult)")

            if rfResult == 0, let ch = channel {
                log("RFCOMM channel open!")
                rfcommChannel = ch
                device = dev
                rfcommReady = true
                Thread.sleep(forTimeInterval: 1)
                writeStatus("CONNECTED")
                return // Success!
            }

            log("RFCOMM failed, will retry...")
            dev.closeConnection()
            Thread.sleep(forTimeInterval: Double(attempt) * 2.0)
        }

        // All attempts failed
        log("All \(maxAttempts) connection attempts failed")
        writeStatus("ERROR: all connection attempts failed")
        exit(1)
    }

    func acceptLoop() {
        while true {
            var clientAddr = sockaddr_un()
            var clientLen = socklen_t(MemoryLayout<sockaddr_un>.size)

            let fd = withUnsafeMutablePointer(to: &clientAddr) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                    accept(serverFd, sockPtr, &clientLen)
                }
            }

            guard fd >= 0 else { continue }
            log("Client connected")

            if clientFd >= 0 { Darwin.close(clientFd) }
            clientFd = fd

            // Only send READY when RFCOMM is actually open
            if rfcommReady {
                "READY\n".withCString { ptr in
                    _ = Darwin.write(fd, ptr, 6)
                }
            }

            // Read from client → forward to RFCOMM
            var buf = [UInt8](repeating: 0, count: 4096)
            while true {
                let n = Darwin.read(fd, &buf, buf.count)
                if n <= 0 { break }

                guard let channel = rfcommChannel else {
                    log("No RFCOMM channel")
                    break
                }

                var data = Array(buf[0..<n])
                let wr = channel.writeSync(&data, length: UInt16(n))
                if wr != 0 {
                    log("RFCOMM write error: \(wr)")
                }
            }

            log("Client disconnected")
            Darwin.close(fd)
            clientFd = -1
        }
    }

    // RFCOMM delegate: device → client
    func rfcommChannelData(_ rfcommChannel: IOBluetoothRFCOMMChannel!, data dataPointer: UnsafeMutableRawPointer!, length dataLength: Int) {
        if clientFd >= 0 {
            _ = Darwin.write(clientFd, dataPointer, dataLength)
        }
    }

    func rfcommChannelOpenComplete(_ rfcommChannel: IOBluetoothRFCOMMChannel!, status error: IOReturn) {
        log("RFCOMM open complete: \(error)")
    }

    func rfcommChannelClosed(_ rfcommChannel: IOBluetoothRFCOMMChannel!) {
        log("RFCOMM channel closed by remote")
        rfcommReady = false
        self.rfcommChannel = nil
        writeStatus("ERROR: RFCOMM closed")

        // Attempt reconnect
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            log("Attempting reconnect...")
            self?.connectWithRetry(maxAttempts: 2)
            // If reconnect succeeds, notify existing client
            if let fd = self?.clientFd, fd >= 0 {
                "READY\n".withCString { ptr in
                    _ = Darwin.write(fd, ptr, 6)
                }
            }
        }
    }
}

signal(SIGINT) { _ in
    unlink(socketPath)
    try? FileManager.default.removeItem(atPath: statusFile)
    exit(0)
}
signal(SIGTERM) { _ in
    unlink(socketPath)
    try? FileManager.default.removeItem(atPath: statusFile)
    exit(0)
}

let bridge = Bridge()

// Bluetooth connection on main thread (IOBluetooth requires it),
// accept loop runs on background thread inside start()
bridge.start()

RunLoop.main.run()
