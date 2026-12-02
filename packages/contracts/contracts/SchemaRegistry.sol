// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IIssuerRegistry} from "./interfaces/IIssuerRegistry.sol";
import {ISchemaRegistry} from "./interfaces/ISchemaRegistry.sol";

contract SchemaRegistry is ISchemaRegistry {
    IIssuerRegistry public immutable issuerRegistry;
    mapping(bytes32 => mapping(bytes32 => mapping(uint32 => bytes32))) public schemaCommitment;

    error InvalidRegistry();
    error UnauthorizedInstitution();
    error InvalidSchema();
    error SchemaAlreadyRegistered();

    constructor(IIssuerRegistry issuerRegistry_) {
        if (address(issuerRegistry_).code.length == 0) revert InvalidRegistry();
        issuerRegistry = issuerRegistry_;
    }

    function registerSchema(bytes32 institutionId, bytes32 schemaId, uint32 version, bytes32 commitment) external {
        if (!issuerRegistry.isInstitutionActive(institutionId) ||
            !issuerRegistry.isInstitutionAdministrator(institutionId, msg.sender)) revert UnauthorizedInstitution();
        if (schemaId == bytes32(0) || version == 0 || commitment == bytes32(0)) revert InvalidSchema();
        if (schemaCommitment[institutionId][schemaId][version] != bytes32(0)) revert SchemaAlreadyRegistered();
        schemaCommitment[institutionId][schemaId][version] = commitment;
        emit SchemaRegistered(institutionId, schemaId, version, commitment);
    }
}
