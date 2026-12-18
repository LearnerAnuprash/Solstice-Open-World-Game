// The admin sign-in page: one password, then on to the dashboard.
const form = /** @type {HTMLFormElement} */ (document.getElementById('login-form'));
const password = /** @type {HTMLInputElement} */ (document.getElementById('password'));
const button = /** @type {HTMLButtonElement} */ (document.getElementById('login-button'));
const error = /** @type {HTMLElement} */ (document.getElementById('login-error'));

// Already signed in: straight to the dashboard.
fetch('/api/admin/me', { credentials: 'same-origin' })
  .then((response) => {
    if (response.ok) location.replace('/admin');
  })
  .catch(() => {});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  if (!password.value) {
    error.textContent = 'Enter the admin password.';
    password.focus();
    return;
  }
  button.disabled = true;
  button.textContent = 'Signing in…';
  try {
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password.value }),
    });
    if (response.ok) {
      location.replace('/admin');
      return;
    }
    const body = await response.json().catch(() => ({}));
    error.textContent = body.error ?? 'Could not sign in. Try again.';
  } catch {
    error.textContent = 'Could not reach the server. Check your connection.';
  }
  button.disabled = false;
  button.textContent = 'Sign in';
  password.select();
});
