// Client-side checks so people see mistakes before reaching the server. The server repeats them.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type FieldErrors = Partial<Record<string, string>>;

export function validateEmail(email: string): FieldErrors {
  if (!email.trim()) return { email: 'Escribe tu correo.' };
  return EMAIL.test(email.trim()) ? {} : { email: 'Escribe un correo válido.' };
}

export function validateAccess(email: string, password: string): FieldErrors {
  const errors = validateEmail(email);
  if (!password) errors.password = 'Escribe tu contraseña.';
  else if (password.length < 8) errors.password = 'La contraseña debe tener al menos 8 caracteres.';
  return errors;
}

export function validatePersonalData(data: { nationalId: string; firstNames: string; lastNames: string }) {
  const errors: FieldErrors = {};
  const id = data.nationalId.toUpperCase().replace(/[\s.]/g, '');
  if (!id) errors.nationalId = 'Escribe tu cédula.';
  else if (!/^[VE]-?\d{6,8}$/.test(id)) errors.nationalId = 'Escribe la cédula como V-20.000.001 o E-80.000.001.';
  if (!data.firstNames.trim()) errors.firstNames = 'Escribe tus nombres.';
  if (!data.lastNames.trim()) errors.lastNames = 'Escribe tus apellidos.';
  return errors;
}
