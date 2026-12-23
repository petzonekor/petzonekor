/**
 * PetZone does not ship demo data.
 *
 * A production install starts with an empty database and the first-run setup
 * wizard creates the owner, head office and organization configuration. This
 * file exists only so older documentation that referenced `db:seed` resolves
 * to a safe no-op instead of a demo dataset.
 */
async function main() {
  console.log('No demo data is seeded. Complete first-run setup from the desktop app.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
