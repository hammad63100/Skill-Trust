// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IIssuerRegistry} from "./interfaces/IIssuerRegistry.sol";
import {ISchemaRegistry} from "./interfaces/ISchemaRegistry.sol";
import {ICredentialRegistry} from "./interfaces/ICredentialRegistry.sol";

contract CredentialRegistry is ICredentialRegistry, AccessControl, Pausable {
    bytes32 public constant PAUSE_ROLE = keccak256("PAUSE_ROLE");
    bytes32 public constant RECOVERY_ROLE = keccak256("RECOVERY_ROLE");
    IIssuerRegistry public immutable issuerRegistry;
    ISchemaRegistry public immutable schemaRegistry;
    mapping(bytes32 => Credential) private credentials;
    mapping(bytes32 => bool) private usedCommitments;

    error InvalidConfiguration();
    error UnauthorizedIssuer();
    error UnauthorizedRevocation();
    error InvalidCredential();
    error DuplicateCredential();
    error UnknownSchema();
    error UnknownCredential();
    error AlreadyRevoked();

    constructor(IIssuerRegistry issuers, ISchemaRegistry schemas, address platformAdmin, address recovery) {
        if (address(issuers).code.length == 0 || address(schemas).code.length == 0 ||
            platformAdmin == address(0) || recovery == address(0)) revert InvalidConfiguration();
        issuerRegistry = issuers;
        schemaRegistry = schemas;
        _grantRole(DEFAULT_ADMIN_ROLE, platformAdmin);
        _grantRole(PAUSE_ROLE, platformAdmin);
        _grantRole(RECOVERY_ROLE, recovery);
    }

    function issueCredential(
        bytes32 id, bytes32 commitment, bytes32 institutionId, bytes32 schemaId, uint32 schemaVersion, uint64 expiresAt
    ) external whenNotPaused {
        if (!issuerRegistry.canIssue(institutionId, msg.sender)) revert UnauthorizedIssuer();
        if (id == bytes32(0) || commitment == bytes32(0) ||
            (expiresAt != 0 && expiresAt <= block.timestamp)) revert InvalidCredential();
        if (schemaRegistry.schemaCommitment(institutionId, schemaId, schemaVersion) == bytes32(0)) revert UnknownSchema();
        if (credentials[id].commitment != bytes32(0) || usedCommitments[commitment]) revert DuplicateCredential();

        credentials[id] = Credential(commitment, institutionId, schemaId, schemaVersion, msg.sender, uint64(block.timestamp), expiresAt, 0);
        usedCommitments[commitment] = true;
        emit CredentialIssued(id, institutionId, msg.sender, commitment);
    }

    function revokeCredential(bytes32 id) external {
        Credential storage credential = credentials[id];
        if (credential.commitment == bytes32(0)) revert UnknownCredential();
        bool institutionAdmin = issuerRegistry.isInstitutionAdministrator(credential.institutionId, msg.sender);
        bool issuingRevoker = credential.issuer == msg.sender && issuerRegistry.canRevoke(credential.institutionId, msg.sender);
        if (!institutionAdmin && !issuingRevoker && !hasRole(RECOVERY_ROLE, msg.sender)) revert UnauthorizedRevocation();
        if (credential.revokedAt != 0) revert AlreadyRevoked();
        credential.revokedAt = uint64(block.timestamp);
        emit CredentialRevoked(id, msg.sender);
    }

    function getCredential(bytes32 id) external view returns (Credential memory) {
        return credentials[id];
    }

    function setIssuancePaused(bool paused_) external onlyRole(PAUSE_ROLE) {
        if (paused_) _pause();
        else _unpause();
        emit IssuancePauseSet(paused_);
    }
}
