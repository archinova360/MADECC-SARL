import 'dotenv/config';
import { syncRootMediaToDatabase } from '../src/server/rootMediaSyncService.ts';

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run') || args.has('-n');
  const triggeredBy = dryRun ? 'CLI Sync Dry-Run' : 'CLI sync:media';

  console.log(`\nMADECC GROUP — Root Directory <-> PostgreSQL Media Sync (${dryRun ? 'DRY RUN' : 'APPLY MODE'})`);
  console.log('='.repeat(72));

  const report = await syncRootMediaToDatabase({ dryRun, triggeredBy });

  console.log(`Scanned public/ files : ${report.scannedPublicFiles}`);
  if (report.publicFolders.length > 0) {
    console.log(
      `Folders detected      : ${report.publicFolders.map((f) => `${f.folder}(${f.count})`).join(', ')}`
    );
  }
  console.log(`Database connected    : ${report.databaseConnected ? 'YES' : 'NO'}`);

  if (!report.databaseConnected) {
    console.log(`\nNotice: ${report.message}`);
    process.exit(0);
  }

  console.log(`Media library new     : ${report.mediaLibraryNewlyRegistered}`);
  console.log(`Media library synced  : ${report.mediaLibraryAlreadyRegistered}`);
  console.log(`Total DB updates      : ${report.totalUpdated}`);
  console.log('-'.repeat(72));

  for (const t of report.tables) {
    const note = t.skippedReason ? ` [skipped: ${t.skippedReason}]` : '';
    console.log(`  ${t.table.padEnd(28)} checked=${String(t.checked).padEnd(4)} updated=${t.updated}${note}`);
  }

  if (report.changes.length > 0) {
    console.log('\nChanges:');
    for (const c of report.changes.slice(0, 50)) {
      const prev = c.previousValue ? c.previousValue.slice(0, 48) : '(empty)';
      console.log(`  [${c.applied ? 'APPLIED' : 'PREVIEW'}] ${c.table} (${c.recordLabel}).${c.field}: ${prev} -> ${c.nextValue}`);
    }
    if (report.changes.length > 50) {
      console.log(`  ... and ${report.changes.length - 50} more changes.`);
    }
  }

  console.log(`\nDone: ${report.message}\n`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Root media sync failed:', err?.message || err);
  process.exit(1);
});
