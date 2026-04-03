import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import selfsigned from "selfsigned";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const certsDir = path.join(__dirname, "..", "certs");

const attrs = [{ name: "commonName", value: "localhost" }];
const options = {
  days: 365,
  keySize: 2048,
  algorithm: "sha256",
  extensions: [
    {
      name: "subjectAltName",
      altNames: [
        { type: 2, value: "localhost" },
        { type: 7, ip: "127.0.0.1" },
      ],
    },
  ],
};

fs.mkdirSync(certsDir, { recursive: true });
const pems = selfsigned.generate(attrs, options);

fs.writeFileSync(path.join(certsDir, "cert.pem"), pems.cert);
fs.writeFileSync(path.join(certsDir, "key.pem"), pems.private);

console.log("Created server/certs/cert.pem and server/certs/key.pem");
console.log("Add to server/.env:");
console.log("  SSL_CERT_PATH=./certs/cert.pem");
console.log("  SSL_KEY_PATH=./certs/key.pem");
