// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IIssuerRegistry} from "./interfaces/IIssuerRegistry.sol";

contract IssuerRegistry is IIssuerRegistry, AccessControl {
    bytes32 public constant PLATFORM_ROLE = keccak256("PLATFORM_ROLE");
    uint8 public constant ISSUE = 1;
    uint8 public constant REVOKE = 2;

    struct Institution { address administrator; bool active; }
    mapping(bytes32 => Institution) private institutions;
    mapping(bytes32 => mapping(address => uint8)) public issuerPermissions;

    error InvalidInstitution();
    error InstitutionAlreadyRegistered();
    error InstitutionInactive();
    error UnauthorizedAdministrator();
    error InvalidPermissions();

    constructor(address platformAdmin) {
        if (platformAdmin == address(0)) revert UnauthorizedAdministrator();
        _grantRole(DEFAULT_ADMIN_ROLE, platformAdmin);
        _grantRole(PLATFORM_ROLE, platformAdmin);
    }

    function registerInstitution(bytes32 id, address administrator) external onlyRole(PLATFORM_ROLE) {
        if (id == bytes32(0) || administrator == address(0)) revert InvalidInstitution();
        if (institutions[id].administrator != address(0)) revert InstitutionAlreadyRegistered();
        institutions[id] = Institution(administrator, true);
        emit InstitutionRegistered(id, administrator);
    }

    function suspendInstitution(bytes32 id) external onlyRole(PLATFORM_ROLE) {
        if (!institutions[id].active) revert InstitutionInactive();
        institutions[id].active = false;
        emit InstitutionSuspended(id);
    }

    function setIssuerPermissions(bytes32 id, address issuer, uint8 permissions) external {
        if (!institutions[id].active) revert InstitutionInactive();
        if (!isInstitutionAdministrator(id, msg.sender)) revert UnauthorizedAdministrator();
        if (issuer == address(0) || permissions > (ISSUE | REVOKE)) revert InvalidPermissions();
        issuerPermissions[id][issuer] = permissions;
        emit IssuerPermissionsSet(id, issuer, permissions);
    }

    function isInstitutionActive(bytes32 id) external view returns (bool) {
        return institutions[id].active;
    }

    function isInstitutionAdministrator(bytes32 id, address actor) public view returns (bool) {
        return actor != address(0) && institutions[id].administrator == actor;
    }

    function canIssue(bytes32 id, address actor) external view returns (bool) {
        return institutions[id].active && issuerPermissions[id][actor] & ISSUE != 0;
    }

    function canRevoke(bytes32 id, address actor) external view returns (bool) {
        return isInstitutionAdministrator(id, actor) ||
            (institutions[id].active && issuerPermissions[id][actor] & REVOKE != 0);
    }
}
