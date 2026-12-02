// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IIssuerRegistry {
    event InstitutionRegistered(bytes32 indexed institutionId, address indexed administrator);
    event InstitutionSuspended(bytes32 indexed institutionId);
    event IssuerPermissionsSet(bytes32 indexed institutionId, address indexed issuer, uint8 permissions);

    /// @notice Registers an institution that passed the platform's off-chain review.
    function registerInstitution(bytes32 institutionId, address administrator) external;
    function suspendInstitution(bytes32 institutionId) external;

    /// @notice Bit 0 permits issuance. Bit 1 permits revocation. Zero removes issuer permissions.
    function setIssuerPermissions(bytes32 institutionId, address issuer, uint8 permissions) external;
    function isInstitutionActive(bytes32 institutionId) external view returns (bool);
    function isInstitutionAdministrator(bytes32 institutionId, address actor) external view returns (bool);
    function canIssue(bytes32 institutionId, address actor) external view returns (bool);

    /// @notice Issuer permission applies while active. Institution administrators can revoke after suspension.
    function canRevoke(bytes32 institutionId, address actor) external view returns (bool);
}
