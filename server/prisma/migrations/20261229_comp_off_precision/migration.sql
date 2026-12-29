ALTER TABLE "employees"
  ALTER COLUMN "comp_off_balance" TYPE DECIMAL(6, 2);

ALTER TABLE "leave_requests"
  ALTER COLUMN "comp_off_hours" TYPE DECIMAL(4, 2);
