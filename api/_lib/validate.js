// Shared input checks for the user API and the admin API.

// Loose destination check for the demo. A real integration must validate per network (checksums, memo/tag).
function validAddress(assetId, a) {
  if (!/^[A-Za-z0-9:_.-]{14,120}$/.test(a)) return false;
  if (assetId === "ethereum") return /^0x[a-fA-F0-9]{40}$/.test(a);
  if (assetId === "bitcoin") return /^(bc1[a-z0-9]{20,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(a);
  return true;
}

// Plain text from a form field: strips anything outside a safe set and caps the length.
const text = (v, max) => String(v == null ? "" : v).replace(/[^A-Za-z0-9 .,&'()@:/_#+-]/g, "").trim().slice(0, max);
const isAssetId = (v) => /^[a-z0-9-]{1,64}$/.test(v);

module.exports = { validAddress, text, isAssetId };
