-- A device is locked once its last report is older than `lock_after`, and nothing is written then.
-- A longer time would open it again, so before it counts the lock is written down. As a trigger it
-- also holds for Undo. The rule itself is `isLocked` in modules/access/domain/lock.ts.
CREATE TRIGGER `locked_stays_locked` BEFORE UPDATE OF `lock_after` ON `settings`
WHEN NEW.`lock_after` > OLD.`lock_after`
BEGIN
  UPDATE `devices` SET `unlocked_at` = NULL
  WHERE NEW.`updated_at` - `last_report_at` >= max(1, OLD.`lock_after`) * 60000;
END;
