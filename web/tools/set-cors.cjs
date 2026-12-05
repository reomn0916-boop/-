// 写真の保存先（Cloud Storage）に、アプリのページから写真を読み込めるよう CORS を設定する。
// 写真帳や現場報告ブック（Excel）に写真を貼るときに必要。
//   GOOGLE_APPLICATION_CREDENTIALS=<サービスアカウント鍵> node tools/set-cors.cjs <バケット名> <プロジェクトID>
const { Storage } = require("@google-cloud/storage");
(async () => {
  const [bucket, project] = process.argv.slice(2);
  const origins = [`https://${project}.web.app`, `https://${project}.firebaseapp.com`, "http://127.0.0.1:5000", "http://localhost:5000"];
  await new Storage({ projectId: project }).bucket(bucket).setCorsConfiguration([{ origin: origins, method: ["GET", "HEAD"], responseHeader: ["Content-Type"], maxAgeSeconds: 3600 }]);
  console.log("CORS を設定しました:", bucket, origins.join(", "));
})().catch(e => { console.error("CORS を設定できませんでした:", e.message); process.exit(1); });
