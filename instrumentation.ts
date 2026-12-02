// The business runs on Malaysia time, but the hosting server's clock is UTC.
// Without this, anything the server works out from a date — planned call
// times, "today", week/month/quarter starts, the dates printed on proposals
// and invoices — is 8 hours off. Setting the process timezone once at
// start-up makes every server-side date calculation use Malaysia time.
export function register() {
  process.env.TZ = "Asia/Kuala_Lumpur";
}
