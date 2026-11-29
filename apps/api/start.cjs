// CommonJS launcher for hosts whose Node.js runner loads the entry file with require()
// (for example Hostinger / LiteSpeed). The app itself is ESM with top-level await.
import('./dist/main.js').catch((err) => {
  console.error(err);
  process.exit(1);
});
