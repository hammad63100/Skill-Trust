import { defineConfig } from "hardhat/config";

export default defineConfig({
  solidity: { version: "0.8.30" },
  networks: {
    localNode: { type: "edr-simulated", chainType: "l1", chainId: 31337 },
  },
});
