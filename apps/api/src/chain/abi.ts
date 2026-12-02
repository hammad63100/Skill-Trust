import { Interface } from "ethers";

export const issuerAbi = new Interface([
  "function registerInstitution(bytes32 institutionId,address administrator)",
  "function suspendInstitution(bytes32 institutionId)",
  "function setIssuerPermissions(bytes32 institutionId,address issuer,uint8 permissions)",
  "function isInstitutionActive(bytes32 institutionId) view returns (bool)",
  "function isInstitutionAdministrator(bytes32 institutionId,address actor) view returns (bool)",
  "function issuerPermissions(bytes32 institutionId,address issuer) view returns (uint8)",
  "function PLATFORM_ROLE() view returns (bytes32)",
  "function hasRole(bytes32 role,address account) view returns (bool)",
  "function canIssue(bytes32 institutionId,address actor) view returns (bool)",
  "function canRevoke(bytes32 institutionId,address actor) view returns (bool)",
  "event InstitutionRegistered(bytes32 indexed institutionId,address indexed administrator)",
  "event InstitutionSuspended(bytes32 indexed institutionId)",
  "event IssuerPermissionsSet(bytes32 indexed institutionId,address indexed issuer,uint8 permissions)",
]);
export const schemaAbi = new Interface([
  "function registerSchema(bytes32 institutionId,bytes32 schemaId,uint32 version,bytes32 commitment)",
  "function schemaCommitment(bytes32 institutionId,bytes32 schemaId,uint32 version) view returns (bytes32)",
  "event SchemaRegistered(bytes32 indexed institutionId,bytes32 indexed schemaId,bytes32 indexed version,bytes32 commitment)",
]);
export const credentialAbi = new Interface([
  "function issueCredential(bytes32 credentialId,bytes32 commitment,bytes32 institutionId,bytes32 schemaId,uint32 schemaVersion,uint64 expiresAt)",
  "function revokeCredential(bytes32 credentialId)",
  "function RECOVERY_ROLE() view returns (bytes32)",
  "function hasRole(bytes32 role,address account) view returns (bool)",
  "function getCredential(bytes32 credentialId) view returns ((bytes32 commitment,bytes32 institutionId,bytes32 schemaId,uint32 schemaVersion,address issuer,uint64 anchoredAt,uint64 expiresAt,uint64 revokedAt))",
  "event CredentialIssued(bytes32 indexed credentialId,bytes32 indexed institutionId,address indexed issuer,bytes32 commitment)",
  "event CredentialRevoked(bytes32 indexed credentialId,address indexed revokedBy)",
]);
