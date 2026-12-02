// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface ICredentialRegistry {
    struct Credential {
        bytes32 commitment;
        bytes32 institutionId;
        bytes32 schemaId;
        uint32 schemaVersion;
        address issuer;
        uint64 anchoredAt;
        uint64 expiresAt;
        uint64 revokedAt;
    }

    event CredentialIssued(bytes32 indexed credentialId, bytes32 indexed institutionId, address indexed issuer, bytes32 commitment);
    event CredentialRevoked(bytes32 indexed credentialId, address indexed revokedBy);
    event IssuancePauseSet(bool paused);

    /// @notice Records authorization at issuance and the existing schema version. A zero expiry means no expiry.
    function issueCredential(
        bytes32 credentialId,
        bytes32 commitment,
        bytes32 institutionId,
        bytes32 schemaId,
        uint32 schemaVersion,
        uint64 expiresAt
    ) external;

    function revokeCredential(bytes32 credentialId) external;

    /// @notice A zero commitment denotes an unknown credential.
    function getCredential(bytes32 credentialId) external view returns (Credential memory);

    /// @notice Pauses new issuance without disabling verification or authorized revocation.
    function setIssuancePaused(bool paused) external;
}
