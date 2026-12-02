import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { createRequire } from "node:module";
import solc from "solc";

const require = createRequire(import.meta.url);
const names = ["IssuerRegistry", "SchemaRegistry", "CredentialRegistry"];
const sources = Object.fromEntries(
  names.map((name) => {
    const path = `contracts/${name}.sol`;
    return [
      path,
      { content: readFileSync(new URL(`../${path}`, import.meta.url), "utf8") },
    ];
  }),
);
const compiled = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources,
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: "cancun",
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
      },
    }),
    {
      import(path) {
        try {
          const file = path.startsWith("@openzeppelin/")
            ? require.resolve(path)
            : fileURLToPath(new URL(`../${path}`, import.meta.url));
          return { contents: readFileSync(file, "utf8") };
        } catch {
          return { error: `Cannot read Solidity import: ${path}` };
        }
      },
    },
  ),
);
const errors = (compiled.errors ?? []).filter(
  (entry) => entry.severity === "error",
);
if (errors.length)
  throw new Error(errors.map((entry) => entry.formattedMessage).join("\n"));
const directory = new URL("../dist/", import.meta.url);
mkdirSync(directory, { recursive: true });
for (const name of names) {
  const artifact = compiled.contracts[`contracts/${name}.sol`][name];
  writeFileSync(
    new URL(`${name}.json`, directory),
    JSON.stringify(
      { abi: artifact.abi, bytecode: `0x${artifact.evm.bytecode.object}` },
      null,
      2,
    ),
  );
}
