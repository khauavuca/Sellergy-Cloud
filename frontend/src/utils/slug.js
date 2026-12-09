// Endereço do link a partir do nome da loja ("Boutique Bella" -> "boutique-bella").
// Mesma regra do backend (onboarding/cadastro.js#slugBase).
export function slugDoNome(nome) {
  return String(nome || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}
