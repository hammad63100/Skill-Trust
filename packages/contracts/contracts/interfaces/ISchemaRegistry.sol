// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface ISchemaRegistry {
    event SchemaRegistered(bytes32 indexed institutionId, bytes32 indexed schemaId, uint32 indexed version, bytes32 commitment);

    /// @notice Registers an immutable, approved schema version for an active institution.
    function registerSchema(bytes32 institutionId, bytes32 schemaId, uint32 version, bytes32 commitment) external;

    /// @return commitment The registered commitment, or zero if the version is unknown.
    function schemaCommitment(bytes32 institutionId, bytes32 schemaId, uint32 version) external view returns (bytes32 commitment);
}
