export const MIN_PASSWORD_LENGTH = 10;

export function passwordRequirements(value) {
  const password = String(value || '');
  return [
    { label: 'At least 10 characters', met: password.length >= MIN_PASSWORD_LENGTH },
    { label: 'An uppercase letter', met: /[A-Z]/.test(password) },
    { label: 'A lowercase letter', met: /[a-z]/.test(password) },
    { label: 'A number', met: /[0-9]/.test(password) },
    { label: 'A symbol', met: /[^A-Za-z0-9\s]/.test(password) },
  ];
}

export function passwordPolicyError(password) {
  if (String(password || '').length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  return passwordRequirements(password).every(rule => rule.met) ? '' : 'Include an uppercase letter, a lowercase letter, a number and a symbol.';
}
