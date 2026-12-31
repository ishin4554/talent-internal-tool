import { createServer, type Server } from 'node:net'

export interface SinkMessage {
  from: string
  to: string[]
  data: string
}

export interface SmtpSink {
  port: number
  messages: SinkMessage[]
  close(): Promise<void>
}

/** Minimal plain-text SMTP server for tests: accepts everything, no AUTH / STARTTLS advertised. */
export function startSmtpSink(port = 0, onMessage?: (msg: SinkMessage) => void): Promise<SmtpSink> {
  const messages: SinkMessage[] = []
  const server: Server = createServer((socket) => {
    let buffer = ''
    let inData = false
    let current: SinkMessage = { from: '', to: [], data: '' }
    const reply = (line: string) => socket.write(`${line}\r\n`)
    reply('220 sink ESMTP')
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n')
          if (end === -1) return
          const done = { ...current, data: buffer.slice(0, end) }
          messages.push(done)
          onMessage?.(done)
          buffer = buffer.slice(end + 5)
          inData = false
          current = { from: '', to: [], data: '' }
          reply('250 queued')
          continue
        }
        const nl = buffer.indexOf('\r\n')
        if (nl === -1) return
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 2)
        const verb = line.slice(0, 4).toUpperCase()
        if (verb === 'EHLO' || verb === 'HELO') reply('250 sink')
        else if (verb === 'MAIL') { current = { ...current, from: line.replace(/^MAIL FROM:\s*/i, '') }; reply('250 ok') }
        else if (verb === 'RCPT') { current = { ...current, to: [...current.to, line.replace(/^RCPT TO:\s*/i, '')] }; reply('250 ok') }
        else if (verb === 'DATA') { inData = true; reply('354 go ahead') }
        else if (line.toUpperCase().startsWith('STARTTLS')) reply('502 STARTTLS not supported')
        else if (verb === 'QUIT') { reply('221 bye'); socket.end() }
        else reply('250 ok')
      }
    })
    socket.on('error', () => socket.destroy())
  })
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      resolve({
        port: typeof address === 'object' && address ? address.port : port,
        messages,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}
