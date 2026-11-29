// Valeurs publiques du projet Supabase. Ne jamais mettre ici la clé "sb_secret_".
const SUPABASE_URL = "https://pgeumwfbticxexroltvi.supabase.co";
const SUPABASE_KEY = "sb_publishable_lRWATJz-L3Bsv2hNLgPb0A_7LWhfzJa";

// "client" sert à toutes les pages pour parler à Supabase
const client = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY);
