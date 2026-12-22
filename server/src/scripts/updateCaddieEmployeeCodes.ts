import { prisma } from '../config/db';
import { normalizePersonName } from '../utils/phepNamImport.util';

/**
 * 147 Caddie Part-time mappings extracted 1-1 from `caddie code.jpg`
 * ordered by ascending `caddieNumber` (CAD-03 -> CAD-246).
 */
const CADDIE_IMAGE_ROWS: ReadonlyArray<[fullName: string, newEmployeeCode: string]> = [
  ['Trần Thị Hồng Nhung', '9069'],
  ['Đỗ Thị Lập', '9070'],
  ['Lê Anh Tuấn', '9072'],
  ['Dương Thị Thanh Thanh', '9073'],
  ['Bùi Thị Mai', '9074'],
  ['Nguyễn Thị Dung', '9075'],
  ['Dương Thị Hà', '9076'],
  ['Phùng Thị Quỳnh', '9077'],
  ['Nguyễn Thị Loan', '9078'],
  ['Văn Minh Huy', '9079'],
  ['Phùng Thị Minh Dương', '9080'],
  ['Lưu Thị Thúy', '9081'],
  ['Phùng Đức Hiếu', '9082'],
  ['Ngô Văn Nam', '9083'],
  ['Bạch Nam Sơn', '9084'],
  ['Nguyễn Thị Hằng', '9085'],
  ['Hà Văn Thái', '9086'],
  ['Nguyễn Văn Đinh', '9087'],
  ['Đào Thị Hà', '9089'],
  ['Nguyễn Thị Hậu', '9091'],
  ['Trần Như Quỳnh', '9092'],
  ['Phạm Thị Thu Hà', '9093'],
  ['Phạm Thị Thư', '9094'],
  ['Dương Thị Tuyết', '9095'],
  ['Nguyễn Thị Nhung', '9096'],
  ['Chu Thị Thanh', '9097'],
  ['Tô Văn May', '9099'],
  ['Nguyễn Thị Huệ', '9100'],
  ['Nguyễn Thị Mai', '9101'],
  ['Bùi Văn Học', '9102'],
  ['Dương Văn Thiết', '9103'],
  ['Nguyễn Thị Hà', '9104'],
  ['Nguyễn Thị Linh', '9105'],
  ['Vũ Thị Giang', '9106'],
  ['Nguyễn Thị Vân', '9107'],
  ['Phan Hồng Sơn', '9109'],
  ['Trần Thị Phong', '9110'],
  ['Nguyễn Đức Lương', '9111'],
  ['Nguyễn Văn Leo', '9112'],
  ['Quyền Thị Mai', '9113'],
  ['Phạm Thị Hải Yến', '9115'],
  ['Lưu Quyết Thắng', '9116'],
  ['Đặng Thị Thanh Thủy', '9118'],
  ['Nguyễn Thị Minh Thúy', '9119'],
  ['Nguyễn Thị Thanh', '9121'],
  ['Lưu Thị Nga', '9122'],
  ['Nguyễn Minh Việt', '9123'],
  ['Quảng Văn Chiến', '9124'],
  ['Nguyễn Thị Luyện', '9125'],
  ['Nguyễn Thị Hoàn', '9128'],
  ['Nguyễn Thị Ngần', '9129'],
  ['Lê Thị Mỹ Dung', '9130'],
  ['Nguyễn Văn Hải', '9131'],
  ['Nguyễn Văn Thưởng', '9132'],
  ['Lê Thị Hoa', '9133'],
  ['Nguyễn Danh Toàn', '9134'],
  ['Trần Thị Phương Nhung', '9135'],
  ['Vũ Thị Hằng', '9136'],
  ['Phùng Thị Sáng', '9138'],
  ['Nguyễn Thị Sen', '9139'],
  ['Hà Thị Thu Hương', '9140'],
  ['Lê Thị Linh', '9215'],
  ['Nguyễn Thị Trang', '9142'],
  ['Nguyễn Thị Giản Đơn', '9143'],
  ['Nguyễn Thị Trà My', '9144'],
  ['Đỗ Văn Thành', '9145'],
  ['Hồ Thị Liên', '9146'],
  ['Đinh Thị Hiếu', '9147'],
  ['Bùi Văn Sĩ', '9148'],
  ['Phùng Thị Hạnh', '9149'],
  ['Hán Thị Thư', '9151'],
  ['Tạ Mạnh Hùng', '9152'],
  ['Trần Thị Ngọc Ánh', '9153'],
  ['Nguyễn Thị Nga', '9154'],
  ['Bùi Hồng Đức', '9155'],
  ['Kiều Thị Huyền', '9157'],
  ['Nguyễn Thị Bích Đào', '9158'],
  ['Lê Hoài Phương', '9159'],
  ['Trần Thị Thúy', '9160'],
  ['Hoàng Ngọc Duy', '9161'],
  ['Phạm Văn Quỳnh', '9162'],
  ['Bùi Văn Tùng', '9163'],
  ['Nguyễn Trường Phi', '9164'],
  ['Phan Văn Khang', '9165'],
  ['Vũ Thị Thùy Giang', '9166'],
  ['Nguyễn Văn An', '9167'],
  ['Hoàng Thị Phượng', '9168'],
  ['Đinh Văn Mạnh', '9170'],
  ['Nguyễn Thị Lê', '9171'],
  ['Bùi Đình Tới', '9173'],
  ['Đặng Văn Sơn', '9174'],
  ['Nguyễn Thị Thảo', '9175'],
  ['Lưu Thị Hương', '9176'],
  ['Nguyễn Thị Thiên Hương', '9177'],
  ['Hoàng Trọng Nghĩa', '9178'],
  ['Lê Thị Yến', '9179'],
  ['Nguyễn Văn Vượng', '9180'],
  ['Lương Văn Trung', '9181'],
  ['Phan Thanh Vương', '9182'],
  ['Dương Thị Yến', '9183'],
  ['Ngô Thị Mỹ Duyên', '9185'],
  ['Nguyễn Thị Hằng', '9187'],
  ['Nguyễn Thị Phượng', '9188'],
  ['Nguyễn Thị Phương Ngân', '9189'],
  ['Nguyễn Thị Lan Anh', '9190'],
  ['Nguyễn Thị Thoa', '9191'],
  ['Ngô Thị Lung Linh', '9192'],
  ['Phan Thị Yên', '9193'],
  ['Nguyễn Thị Hà', '9194'],
  ['Phạm Thị Hạnh', '9195'],
  ['Trần Thị Bích Huệ', '9196'],
  ['Ngô Thị Chung', '9198'],
  ['Đỗ Thị Thương', '9199'],
  ['Trần Thị Trang', '9200'],
  ['Nguyễn Thị Nhung', '9201'],
  ['Lê Thị Ánh', '9203'],
  ['Hoàng Thị Dung', '9205'],
  ['Phùng Thị Lành', '9206'],
  ['Nguyễn Thị Yến Hân', '9209'],
  ['Hoàng Hải Yến', '9210'],
  ['Nguyễn Thị Trà My', '9211'],
  ['Lê Thị Thùy Ly', '9214'],
  ['Đào Thị Hà', '9212'],
  ['Nguyễn Thị Yến Nhi', '9216'],
  ['Lê Thị Huyên', '9217'],
  ['Hoàng Thị Hoài', '9218'],
  ['Dương Thị Bích Loan', '9219'],
  ['Lê Thị Ngân', '9221'],
  ['Hoàng Thị Thủy', '9222'],
  ['Trần Phương Linh', '9223'],
  ['Nguyễn Xuân Nỡ', '9224'],
  ['Trần Tuấn Anh', '9225'],
  ['Phan Thị Vân Anh', '9226'],
  ['Nguyễn Thị Hương', '9227'],
  ['Nguyễn Kim Thoa', '9228'],
  ['Trần Thị Thu Uyên', '9229'],
  ['Đào Thị Hằng', '9231'],
  ['Phạm Thị Trà Ly', '9232'],
  ['Lê Xuân Đạt', '9233'],
  ['Phạm Quang Vinh', '9234'],
  ['Nguyễn Thị Giang', '9235'],
  ['Nguyễn Minh Trang', '9236'],
  ['Đỗ Thị Huyền', '9237'],
  ['Nguyễn Ngọc Hào', '9238'],
  ['Tạ Bá Anh', '9239'],
  ['Đào Thị Thu', '9240'],
  ['Nguyễn Thúy Nga', '9241'],
];

async function main() {
  const apply = process.argv.includes('--apply');
  const modeLabel = apply ? 'APPLY' : 'DRY-RUN';

  console.log(`[updateCaddieEmployeeCodes] Mode: ${modeLabel}`);
  console.log(`[updateCaddieEmployeeCodes] Image rows count: ${CADDIE_IMAGE_ROWS.length}`);

  const cadEmployees = await prisma.employee.findMany({
    where: {
      department: { code: { contains: 'Caddie', mode: 'insensitive' } },
      employeeCode: { startsWith: 'CAD' },
    },
    select: {
      id: true,
      employeeCode: true,
      caddieNumber: true,
      fullName: true,
    },
  });
  cadEmployees.sort((a, b) => Number(a.caddieNumber || 0) - Number(b.caddieNumber || 0));

  console.log(`[updateCaddieEmployeeCodes] DB CAD-* rows count: ${cadEmployees.length}`);

  if (cadEmployees.length !== CADDIE_IMAGE_ROWS.length) {
    throw new Error(
      `Count mismatch: DB has ${cadEmployees.length} CAD-* employees, image list has ${CADDIE_IMAGE_ROWS.length}.`
    );
  }

  // Check duplicates in image codes
  const seenCodes = new Set<string>();
  const duplicateCodes: string[] = [];
  for (const [, code] of CADDIE_IMAGE_ROWS) {
    if (seenCodes.has(code)) duplicateCodes.push(code);
    seenCodes.add(code);
  }
  if (duplicateCodes.length > 0) {
    throw new Error(`Duplicate employeeCodes in image mapping: ${duplicateCodes.join(', ')}`);
  }

  // Check conflicts against existing DB employees (outside CAD-*)
  const targetCodes = CADDIE_IMAGE_ROWS.map(([, code]) => code);
  const existingConflicts = await prisma.employee.findMany({
    where: {
      employeeCode: { in: targetCodes },
    },
    select: { id: true, employeeCode: true, fullName: true, caddieNumber: true },
  });
  const cadIdSet = new Set(cadEmployees.map((e) => e.id));
  const realConflicts = existingConflicts.filter((e) => !cadIdSet.has(e.id));
  if (realConflicts.length > 0) {
    console.error('Conflicts with existing employees:', realConflicts);
    throw new Error(`Found ${realConflicts.length} employeeCode conflicts in DB.`);
  }

  // Check 1-1 name match
  const mismatches: Array<{
    idx: number;
    caddieNumber: string | null;
    oldCode: string;
    dbName: string;
    imgName: string;
    newCode: string;
  }> = [];

  const plan = cadEmployees.map((emp, idx) => {
    const [imgName, newEmployeeCode] = CADDIE_IMAGE_ROWS[idx];
    const matched = normalizePersonName(emp.fullName) === normalizePersonName(imgName);
    if (!matched) {
      mismatches.push({
        idx: idx + 1,
        caddieNumber: emp.caddieNumber,
        oldCode: emp.employeeCode,
        dbName: emp.fullName,
        imgName,
        newCode: newEmployeeCode,
      });
    }
    return {
      id: emp.id,
      caddieNumber: emp.caddieNumber,
      fullName: emp.fullName,
      oldCode: emp.employeeCode,
      newCode: newEmployeeCode,
      imgName,
      matched,
    };
  });

  if (mismatches.length > 0) {
    console.error(`[updateCaddieEmployeeCodes] NAME MISMATCHES (${mismatches.length}):`);
    console.table(mismatches);
    throw new Error('Aborting because some names do not match 1-1 between DB and image.');
  }

  console.log('[updateCaddieEmployeeCodes] All 147/147 names match 1-1, 0 duplicates, 0 DB conflicts!');
  console.table(
    plan.slice(0, 8).map((p) => ({
      caddie: p.caddieNumber,
      fullName: p.fullName,
      change: `${p.oldCode} -> ${p.newCode}`,
    }))
  );
  console.table(
    plan.slice(-5).map((p) => ({
      caddie: p.caddieNumber,
      fullName: p.fullName,
      change: `${p.oldCode} -> ${p.newCode}`,
    }))
  );

  if (!apply) {
    console.log('[updateCaddieEmployeeCodes] Dry-run complete. Pass --apply to write to DB.');
    return;
  }

  await prisma.$transaction(
    plan.map((p) =>
      prisma.employee.update({
        where: { id: p.id },
        data: { employeeCode: p.newCode },
      })
    )
  );

  const remainingCad = await prisma.employee.count({
    where: { employeeCode: { startsWith: 'CAD-' } },
  });
  console.log(`[updateCaddieEmployeeCodes] APPLIED ${plan.length} updates. Remaining CAD-*: ${remainingCad}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
