import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { it, expect } from "vitest";
it("el programa reintenta tras un 502 y oculta la ficha", async () => {
  const token = "secreto-de-prueba";
  let calls = 0;
  const server = createServer((req, res) => {
    if (req.headers.authorization !== "Bearer " + token) return res.writeHead(401).end();
    if (!calls++) return res.writeHead(502).end(token);
    res.end(JSON.stringify([{ id: 5, text: token }]));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ["scripts/pedidos-chat.mjs", "esperar"],
      {
        env: {
          NODE_ENV: "test",
          PRINCIPAL_URL: "http://127.0.0.1:" + address.port,
          PRINCIPAL_AGENTE_TOKEN: token,
        },
        timeout: 8000,
      },
    );
    expect(calls).toBe(2);
    expect(JSON.parse(stdout)[0].id).toBe(5);
    expect(stdout + stderr).not.toContain(token);
  } finally {
    server.close();
  }
});
