import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { ContractFactory } from "ethers";

export async function deployRegistries(signer, administrator, recovery) {
  const deploy = async (name, args) => {
    const { abi, bytecode } = JSON.parse(
      readFileSync(new URL(`../dist/${name}.json`, import.meta.url), "utf8"),
    );
    const contract = await new ContractFactory(abi, bytecode, signer).deploy(
      ...args,
    );
    const receipt = await contract.deploymentTransaction().wait();
    if (!receipt || receipt.status !== 1)
      throw new Error(`Deployment failed: ${name}`);
    return {
      contract,
      address: await contract.getAddress(),
      deploymentBlock: receipt.blockNumber,
    };
  };
  const issuer = await deploy("IssuerRegistry", [administrator]);
  const schema = await deploy("SchemaRegistry", [issuer.address]);
  const credential = await deploy("CredentialRegistry", [
    issuer.address,
    schema.address,
    administrator,
    recovery,
  ]);
  return { issuer, schema, credential };
}
