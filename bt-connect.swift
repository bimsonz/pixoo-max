import Foundation
import IOBluetooth

let outputFile = NSHomeDirectory() + "/projects/pixoo-max/bt-connect-output.txt"

class Logger {
    let fh: FileHandle?
    init() {
        FileManager.default.createFile(atPath: outputFile, contents: nil)
        fh = FileHandle(forWritingAtPath: outputFile)
    }
    func log(_ msg: String) {
        print(msg)
        fh?.write((msg + "\n").data(using: .utf8)!)
    }
    func close() { fh?.closeFile() }
}

let logger = Logger()

func buildFrame(_ cmd: UInt8, _ payload: [UInt8]) -> [UInt8] {
    let dataLen = UInt16(payload.count + 3)
    let body: [UInt8] = [UInt8(dataLen & 0xff), UInt8(dataLen >> 8), cmd] + payload
    let checksum = body.reduce(UInt16(0)) { $0 + UInt16($1) } & 0xffff
    return [0x01] + body + [UInt8(checksum & 0xff), UInt8(checksum >> 8), 0x02]
}

class BTConnector: NSObject, IOBluetoothRFCOMMChannelDelegate {
    var openChannel: IOBluetoothRFCOMMChannel?
    var receivedData = Data()

    func start() {
        logger.log("=== Pixoo Max Direct RFCOMM (no serial port) ===")

        guard let device = IOBluetoothDevice(addressString: "11:75:58:18:BA:81") else {
            logger.log("No device")
            done()
            return
        }

        // Step 1: Remove pairing to release serial port driver
        logger.log("Step 1: Removing device to release serial port...")
        // Use blueutil to unpair
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/opt/homebrew/bin/blueutil")
        task.arguments = ["--unpair", "11:75:58:18:BA:81"]
        try? task.run()
        task.waitUntilExit()
        logger.log("Unpair exit code: \(task.terminationStatus)")
        Thread.sleep(forTimeInterval: 2)

        // Verify serial port is gone
        let serialExists = FileManager.default.fileExists(atPath: "/dev/cu.Pixoo-Max")
        logger.log("Serial port exists: \(serialExists)")

        // Step 2: Get a fresh device handle
        logger.log("\nStep 2: Getting fresh device handle...")
        guard let freshDevice = IOBluetoothDevice(addressString: "11:75:58:18:BA:81") else {
            logger.log("Failed to get fresh handle")
            done()
            return
        }

        // Step 3: Establish ACL connection
        logger.log("Step 3: ACL connection...")
        let aclResult = freshDevice.openConnection(nil, withPageTimeout: 15000, authenticationRequired: false)
        logger.log("ACL result: \(aclResult)")
        Thread.sleep(forTimeInterval: 3)
        logger.log("Connected: \(freshDevice.isConnected())")

        if !freshDevice.isConnected() {
            logger.log("ACL connection failed!")
            done()
            return
        }

        // Step 4: SDP query
        logger.log("\nStep 4: SDP...")
        freshDevice.performSDPQuery(nil)
        Thread.sleep(forTimeInterval: 3)

        if let services = freshDevice.services as? [IOBluetoothSDPServiceRecord] {
            for svc in services {
                var ch: BluetoothRFCOMMChannelID = 0
                svc.getRFCOMMChannelID(&ch)
                logger.log("  Service: ch=\(ch), name=\(svc.getServiceName() ?? "?")")
            }
        }

        // Step 5: Open RFCOMM channel directly
        logger.log("\nStep 5: Direct RFCOMM ch1...")
        let serialExists2 = FileManager.default.fileExists(atPath: "/dev/cu.Pixoo-Max")
        logger.log("Serial port exists now: \(serialExists2)")

        var rfcommChannel: IOBluetoothRFCOMMChannel?
        let rfResult = freshDevice.openRFCOMMChannelSync(&rfcommChannel, withChannelID: 1, delegate: self)
        logger.log("RFCOMM result: \(rfResult) (\(String(format: "0x%08x", UInt32(bitPattern: Int32(rfResult)))))")

        if rfResult == 0, let channel = rfcommChannel {
            logger.log("*** RFCOMM CHANNEL OPEN! ***")
            openChannel = channel
            Thread.sleep(forTimeInterval: 1)

            func send(_ label: String, _ cmd: UInt8, _ payload: [UInt8]) {
                var frame = buildFrame(cmd, payload)
                let hex = frame.map { String(format: "%02x", $0) }.joined()
                let wr = channel.writeSync(&frame, length: UInt16(frame.count))
                logger.log("\(label): \(hex) -> write=\(wr)")
            }

            send("Brightness 100", 0x74, [100])
            Thread.sleep(forTimeInterval: 2)

            // Send solid RED image (32x32, 1-color palette, cmd 0x44)
            var imgPayload: [UInt8] = [0x00, 0x0A, 0x0A, 0x04] // prefix
            imgPayload += [0xAA, 0x83, 0x00, 0x00, 0x00, 0x03, 0x01, 0x00] // header: size=131, time=0, type=3, colors=1
            imgPayload += [0xFF, 0x00, 0x00] // palette: red
            imgPayload += [UInt8](repeating: 0, count: 128) // pixels: all index 0
            send("Image RED", 0x44, imgPayload)
            Thread.sleep(forTimeInterval: 30)

            channel.close()
            logger.log("\n=== SUCCESS - Channel closed ===")
        } else {
            logger.log("RFCOMM failed, trying serial port from same process...")

            Thread.sleep(forTimeInterval: 1)
            let serialFd = Darwin.open("/dev/cu.Pixoo-Max", O_RDWR | O_NOCTTY | O_NONBLOCK)
            guard serialFd >= 0 else {
                logger.log("Serial port open failed: errno=\(errno)")
                freshDevice.closeConnection()
                done()
                return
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
            logger.log("Serial port opened!")

            func sendSerial(_ label: String, _ cmd: UInt8, _ payload: [UInt8]) {
                var frame = buildFrame(cmd, payload)
                let hex = frame.map { String(format: "%02x", $0) }.joined()
                let w = Darwin.write(serialFd, &frame, frame.count)
                logger.log("\(label): \(hex) -> wrote \(w) bytes")
            }

            sendSerial("Brightness 100", 0x74, [100])
            Thread.sleep(forTimeInterval: 10)

            sendSerial("Brightness 0", 0x74, [0])
            Thread.sleep(forTimeInterval: 10)

            sendSerial("Brightness 100", 0x74, [100])
            Thread.sleep(forTimeInterval: 10)

            Darwin.close(serialFd)
            logger.log("\n=== SERIAL TEST DONE ===")
        }

        freshDevice.closeConnection()
        done()
    }

    func done() {
        logger.log("\n=== DONE ===")
        logger.close()
        exit(0)
    }

    func rfcommChannelOpenComplete(_ rfcommChannel: IOBluetoothRFCOMMChannel!, status error: IOReturn) {
        logger.log("RFCOMM open complete: \(error)")
    }

    func rfcommChannelData(_ rfcommChannel: IOBluetoothRFCOMMChannel!, data dataPointer: UnsafeMutableRawPointer!, length dataLength: Int) {
        let data = Data(bytes: dataPointer, count: dataLength)
        logger.log("<< RECEIVED \(dataLength) bytes: \(data.map { String(format: "%02x", $0) }.joined())")
    }

    func rfcommChannelClosed(_ rfcommChannel: IOBluetoothRFCOMMChannel!) {
        logger.log("RFCOMM channel closed by remote")
    }
}

let connector = BTConnector()
connector.start()

DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
    logger.log("Timeout")
    logger.close()
    exit(1)
}

RunLoop.main.run()
