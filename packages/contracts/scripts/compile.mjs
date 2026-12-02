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
const settings = {
  optimizer: { enabled: true, runs: 200 },
  evmVersion: "cancun",
  outputSelection: {
    "*": {
      "*": [
        "abi",
        "evm.bytecode.object",
        "evm.deployedBytecode.object",
        "evm.deployedBytecode.immutableReferences",
      ],
    },
  },
};
const resolved = { ...sources };
const compiled = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources,
      settings,
    }),
    {
      import(path) {
        try {
          const file = path.startsWith("@openzeppelin/")
            ? require.resolve(path)
            : fileURLToPath(new URL(`../${path}`, import.meta.url));
          const contents = readFileSync(file, "utf8");
          resolved[path] = { content: contents };
          return { contents };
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
writeFileSync(
  new URL("verification-input.json", directory),
  JSON.stringify(
    { language: "Solidity", sources: resolved, settings },
    null,
    2,
  ),
);
for (const name of names) {
  const artifact = compiled.contracts[`contracts/${name}.sol`][name];
  writeFileSync(
    new URL(`${name}.json`, directory),
    JSON.stringify(
      {
        abi: artifact.abi,
        bytecode: `0x${artifact.evm.bytecode.object}`,
        runtimeBytecode: `0x${artifact.evm.deployedBytecode.object}`,
        immutableReferences: artifact.evm.deployedBytecode.immutableReferences,
      },
      null,
      2,
    ),
  );
}
