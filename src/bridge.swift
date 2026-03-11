import Foundation
import IOBluetooth

// Hybrid bridge: tries RFCOMM first, falls back to serial port.
// When pairing happens during ACL, macOS creates the serial port driver
// which blocks RFCOMM. In that case, use the serial port from this process.

let socketPath = "/tmp/pixoo-bridge.sock"
let serialPath = "/dev/cu.Pixoo-Max"
let statusFile = "/tmp/pixoo-bridge-status"
let address = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "11:75:58:18:BA:81"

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

enum DataChannel {
    case rfcomm(IOBluetoothRFCOMMChannel)
    case serial(Int32)
}

class Bridge: NSObject, IOBluetoothRFCOMMChannelDelegate {
    var dataChannel: DataChannel?
    var device: IOBluetoothDevice?
    var serverFd: Int32 = -1
    var clientFd: Int32 = -1

    func start() {
        writeStatus("STARTING")

        // Step 1: Create Unix socket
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

        // Step 2: ACL connection
        log("ACL connection...")
        guard let dev = IOBluetoothDevice(addressString: address) else {
            log("Cannot create device handle")
            writeStatus("ERROR: no device")
            exit(1)
        }
        device = dev

        let aclResult = dev.openConnection(nil, withPageTimeout: 15000, authenticationRequired: false)
        log("ACL result: \(aclResult)")
        Thread.sleep(forTimeInterval: 3)

        guard dev.isConnected() else {
            log("ACL failed")
            writeStatus("ERROR: ACL failed")
            exit(1)
        }
        log("ACL connected")

        // Step 3: Try RFCOMM first
        log("Trying RFCOMM channel 1...")
        var channel: IOBluetoothRFCOMMChannel?
        let rfResult = dev.openRFCOMMChannelSync(&channel, withChannelID: 1, delegate: self)

        if rfResult == 0, let ch = channel {
            log("RFCOMM channel open!")
            dataChannel = .rfcomm(ch)
        } else {
            log("RFCOMM failed (\(rfResult)), trying serial port...")

            // Pairing likely happened → serial port should exist
            Thread.sleep(forTimeInterval: 1)
            let serialFd = Darwin.open(serialPath, O_RDWR | O_NOCTTY | O_NONBLOCK)
            guard serialFd >= 0 else {
                log("Serial open also failed: errno=\(errno)")
                writeStatus("ERROR: no channel available")
                exit(1)
            }

            // Configure serial port
            var options = termios()
            tcgetattr(serialFd, &options)
            cfsetispeed(&options, speed_t(B115200))
            cfsetospeed(&options, speed_t(B115200))
            options.c_cflag |= UInt(CS8 | CLOCAL | CREAD)
            options.c_cflag &= ~UInt(PARENB | CSTOPB)
            options.c_lflag &= ~UInt(ICANON | ECHO | ECHOE | ISIG)
            options.c_oflag &= ~UInt(OPOST)
            options.c_iflag &= ~UInt(IXON | IXOFF | IXANY)
            tcsetattr(serialFd, TCSANOW, &options)

            var flags = fcntl(serialFd, F_GETFL, 0)
            flags &= ~O_NONBLOCK
            _ = fcntl(serialFd, F_SETFL, flags)

            log("Serial port opened")
            dataChannel = .serial(serialFd)

            // Serial read loop (forward device responses to client)
            DispatchQueue.global(qos: .default).async { [weak self] in
                self?.serialReadLoop(serialFd)
            }
        }

        Thread.sleep(forTimeInterval: 1)
        writeStatus("CONNECTED")

        // Accept client connections
        acceptLoop()
    }

    func serialReadLoop(_ fd: Int32) {
        var buf = [UInt8](repeating: 0, count: 4096)
        let flags = fcntl(fd, F_GETFL, 0)
        _ = fcntl(fd, F_SETFL, flags | O_NONBLOCK)

        while true {
            let n = Darwin.read(fd, &buf, buf.count)
            if n > 0 && clientFd >= 0 {
                _ = Darwin.write(clientFd, buf, n)
            }
            Thread.sleep(forTimeInterval: 0.01)
        }
    }

    func writeToDevice(_ data: UnsafePointer<UInt8>, length: Int) {
        guard let channel = dataChannel else { return }

        switch channel {
        case .rfcomm(let ch):
            var buf = Array(UnsafeBufferPointer(start: data, count: length))
            let wr = ch.writeSync(&buf, length: UInt16(length))
            if wr != 0 {
                log("RFCOMM write error: \(wr)")
            }
        case .serial(let fd):
            var written = 0
            while written < length {
                let w = Darwin.write(fd, data + written, length - written)
                if w <= 0 {
                    log("Serial write error: errno=\(errno)")
                    break
                }
                written += w
            }
        }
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

            "READY\n".withCString { ptr in
                _ = Darwin.write(fd, ptr, 6)
            }

            var buf = [UInt8](repeating: 0, count: 4096)
            while true {
                let n = Darwin.read(fd, &buf, buf.count)
                if n <= 0 { break }
                buf.withUnsafeBufferPointer { ptr in
                    writeToDevice(ptr.baseAddress!, length: n)
                }
            }

            log("Client disconnected")
            Darwin.close(fd)
            clientFd = -1
        }
    }

    // RFCOMM delegate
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
        writeStatus("ERROR: RFCOMM closed")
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

DispatchQueue.global(qos: .userInitiated).async {
    bridge.start()
}

RunLoop.main.run()
