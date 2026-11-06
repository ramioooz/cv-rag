export default function AdminSignInPage() {
  return (
    <main>
      <h1>Admin sign-in</h1>
      <form method="post" action="/api/admin/sign-in">
        <label htmlFor="password">Admin password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
