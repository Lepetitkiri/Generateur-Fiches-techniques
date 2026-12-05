/**
 * CONTRÔLE D'ACCÈS
 * Le mot de passe n'est pas stocké : seule son empreinte PBKDF2 l'est.
 * Vérification côté navigateur uniquement, donc contournable par un utilisateur averti.
 */

const SEL = "3lGdLk7Yz/ptlY1LLD4WYw==";
const EMPREINTE = "cSH90lfjBGxTCnLhsZvwKU9HyejpEz0m9DM3GGvNMEw=";
const ITERATIONS = 600000;

const MAX_TENTATIVES = 5;
const DUREE_BLOCAGE_MS = 24 * 60 * 60 * 1000;
const CLE_ACCES = '_session_id';
const CLE_TENTATIVES = '_session_tentatives';

/**
 * Calcule l'empreinte PBKDF2 (SHA-256) d'un mot de passe.
 * @param {string} motDePasse
 * @returns {Promise<string>} Empreinte en base64.
 */
async function calculerEmpreinte(motDePasse) {
    const cle = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(motDePasse), 'PBKDF2', false, ['deriveBits']);
    const sel = Uint8Array.from(atob(SEL), c => c.charCodeAt(0));
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations: ITERATIONS }, cle, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

/**
 * Indique si ce navigateur a déjà un accès mémorisé.
 * Convertit au passage l'ancien format (mot de passe encodé) en empreinte.
 * @returns {Promise<boolean>}
 */
async function accesMemorise() {
    const valeur = localStorage.getItem(CLE_ACCES);
    if (!valeur) return false;
    if (valeur === EMPREINTE) return true;

    let ancienMotDePasse = null;
    try {
        ancienMotDePasse = atob(valeur);
    } catch (erreur) {
        // Valeur illisible : elle sera supprimée
    }

    if (ancienMotDePasse && await calculerEmpreinte(ancienMotDePasse) === EMPREINTE) {
        localStorage.setItem(CLE_ACCES, EMPREINTE);
        return true;
    }

    localStorage.removeItem(CLE_ACCES);
    return false;
}

/** Lit le compteur d'échecs ; repart de zéro après 24 h ou si la donnée est illisible. */
function lireTentatives() {
    try {
        const suivi = JSON.parse(localStorage.getItem(CLE_TENTATIVES));
        if (suivi && Date.now() - suivi.debut < DUREE_BLOCAGE_MS) return suivi;
    } catch (erreur) {
        // Donnée corrompue : on l'ignore
    }
    return { nombre: 0, debut: Date.now() };
}

/**
 * Affiche l'application, en demandant le mot de passe si nécessaire.
 * La promesse ne se résout qu'une fois l'accès autorisé.
 * @returns {Promise<void>}
 */
export async function verifierAcces() {
    const ecran = document.getElementById('ecran-acces');
    const application = document.getElementById('application');
    const formulaire = document.getElementById('form-acces');
    const champ = document.getElementById('motDePasse');
    const boutonAfficher = document.getElementById('btn-afficher');
    const boutonValider = document.getElementById('btn-valider');
    const message = document.getElementById('message-acces');

    function ouvrirApplication() {
        ecran.remove();
        application.classList.remove('hidden');
    }

    function desactiverSaisie(texte) {
        champ.value = "";
        champ.disabled = true;
        boutonAfficher.disabled = true;
        boutonValider.disabled = true;
        message.textContent = texte;
    }

    /** Désactive la saisie si la limite est atteinte. */
    function bloquerSiLimiteAtteinte() {
        const suivi = lireTentatives();
        if (suivi.nombre < MAX_TENTATIVES) return false;

        const reprise = new Date(suivi.debut + DUREE_BLOCAGE_MS).toLocaleString('fr-FR');
        desactiverSaisie(`Trop de tentatives. Rechargez la page à partir du ${reprise}.`);
        return true;
    }

    // crypto.subtle n'existe qu'en HTTPS ou en local
    if (!globalThis.crypto?.subtle) {
        ecran.classList.remove('hidden');
        desactiverSaisie("Ouvrez l'application en HTTPS ou via un serveur local.");
        return new Promise(() => { });
    }

    if (await accesMemorise()) {
        ouvrirApplication();
        return;
    }

    ecran.classList.remove('hidden');
    if (!bloquerSiLimiteAtteinte()) champ.focus();

    boutonAfficher.addEventListener('click', () => {
        const masque = champ.type === 'password';
        champ.type = masque ? 'text' : 'password';
        boutonAfficher.textContent = masque ? 'Masquer' : 'Afficher';
    });

    return new Promise(resoudre => {
        formulaire.addEventListener('submit', async (e) => {
            e.preventDefault();

            // Une saisie vide n'est pas comptée comme un essai
            if (!champ.value || bloquerSiLimiteAtteinte()) return;

            // Bouton désactivé pendant le calcul pour éviter les doubles envois
            boutonValider.disabled = true;
            message.textContent = "Vérification...";
            const empreinte = await calculerEmpreinte(champ.value);

            if (empreinte === EMPREINTE) {
                localStorage.setItem(CLE_ACCES, EMPREINTE);
                localStorage.removeItem(CLE_TENTATIVES);
                ouvrirApplication();
                resoudre();
                return;
            }

            const suivi = lireTentatives();
            suivi.nombre++;
            localStorage.setItem(CLE_TENTATIVES, JSON.stringify(suivi));

            if (bloquerSiLimiteAtteinte()) return;

            boutonValider.disabled = false;
            message.textContent = `Mot de passe incorrect. Essais restants : ${MAX_TENTATIVES - suivi.nombre}.`;
            champ.value = "";
            champ.focus();
        });
    });
}
