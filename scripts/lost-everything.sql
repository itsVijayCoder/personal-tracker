-- Opens set-up again when every passkey and recovery code is lost. docs/runbooks/release.md says
-- how to use it. Records stay. The owner goes last, so set-up is closed until all of it is done.
DELETE FROM used_once;
DELETE FROM grants;
DELETE FROM devices;
DELETE FROM pins;
DELETE FROM recovery_codes;
DELETE FROM passkeys;
DELETE FROM owner;
