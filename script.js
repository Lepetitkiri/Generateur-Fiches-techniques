/**
 * ==============================================================================
 * APPLICATION : Générateur de Fiches Techniques - Ramery Génie Thermique
 * DESCRIPTION : Automatisation de la création d'arborescence projet à partir
 * d'un export Excel de suivi de plans.
 * ==============================================================================
 */
import { resetInterfaceDepot, trouverConfigurationMateriel, genererDocument, nomUnique, causeLisible, afficherBilan, masquerBilan } from './utils.js';
import { REFERENTIEL_MATERIEL } from './ressources.js';
import { verifierAcces } from './acces.js';

// Le reste du module attend que l'accès soit validé
await verifierAcces();



/**
 * Vérifie si le fichier déposé est un document Excel valide.
 * @param {File} file - Le fichier à vérifier.
 * @returns {boolean}
 */
function estExcelValide(file) {
    const extensionAttendue = ".xlsx";
    const estExcel = file.name.toLowerCase().endsWith(extensionAttendue);

    if (!estExcel) {
        alert(`❌ Erreur : Le fichier reçu est incorrect.\n\nSeul le format .xlsx est accepté. Veuillez déposer le fichier Excel "Liste plans NDC & Bordereaux & Planning" et retenter le coup !`);
        return false;
    }
    return true;
}

/**
 * Contenu binaire des modèles Word récupérés via le réseau.
 * Stockés en global pour être réutilisés lors de la génération des fiches.
 * Initialisés à null au démarrage car les templates ne sont pas encore chargés
 * @type {ArrayBuffer|null}
 */
window.templateFTBinaire = null; // Template Fiche technique
window.templateNDCBinaire = null; // Template Note de calcul


/**
 * Fonction asynchrone permettant de récupérer le fichier modèle Word (Template-FT.docx).
 * Met à jour dynamiquement l'interface utilisateur selon l'état de la requête.
 * @async
 * @function initialiserTemplate
 * @returns {Promise<void>}
 */
async function initialiserTemplate() {

    // Récupération des éléments HTML créés à l'étape précédente pour mettre à jour l'interface.
    const statusIcon = document.getElementById('status-icon');
    const statusText = document.getElementById('status-text');
    const statusBar = document.getElementById('template-status');

    try {
        const version = Date.now();

        // 1. Chargement du modèle Fiche Technique
        const reponseFT = await fetch(`./Template-FT.docx?v=${version}`);
        if (!reponseFT.ok) throw new Error('Modèle Word de Fiche Technique introuvable sur le serveur.');
        // Transformation de la réponse brute du serveur en données binaires pour utilisation par PizZip plus tard.
        window.templateFTBinaire = await reponseFT.arrayBuffer();

        // 2. Chargement du modèle Note de Calcul
        const reponseNDC = await fetch(`./Template-NDC.docx?v=${version}`);
        if (!reponseNDC.ok) throw new Error('Modèle NDC introuvable.');
        window.templateNDCBinaire = await reponseNDC.arrayBuffer();

        // Mise à jour de l'interface utilisateur si succès
        statusText.textContent = 'Modèle Word opérationnel';
        statusIcon.textContent = '✅';
        statusBar.classList.add('status-success');
        statusIcon.classList.remove('spin-animation'); /*suppression de l'animation rotation*/

    } catch (erreur) {

        // GESTION DE L'ERREUR
        // Si le chemin est faux ou si le fichier est corrompu, ce bloc s'exécute.
        console.error('Échec de l\'acquisition des templates :', erreur);

        // Mise à jour de l'interface utilisateur si succès
        statusIcon.textContent = '❌';
        statusText.textContent = 'Erreur : Modèles Word de base non chargés.\n\nVeuillez contacter Domitille pour corriger le bug !';
        statusBar.classList.add('status-error');

        // On arrête la rotation pour marquer l'arrêt définitif du processus.
        statusIcon.classList.remove('spin-animation');
    }
}

/// Appel à la fonction
initialiserTemplate();





/** @type {HTMLElement} Zone de dépôt des fichiers */
const dropArea = document.getElementById('drop-area');

/** @type {HTMLInputElement} Champ de sélection de fichier */
const fileInput = document.getElementById('fileInput');

/** @type {HTMLButtonElement} Bouton de lancement du processus */
const processBtn = document.getElementById('processBtn');

/** * État global de l'application
 * @namespace
 */
window.fichierSource = null;
window.projetActif = null;

/**
 * MODULE 1 : GESTION DES ENTRÉES FICHIERS
 * Initialisation des écouteurs d'événements pour l'acquisition du document.
 */

// Neutralisation des comportements natifs du navigateur pour le drag & drop
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropArea.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
    });
});

/** @listens drop */
dropArea.addEventListener('drop', (e) => {
    const files = e.dataTransfer.files;
    if (files.length > 0) chargerFichier(files[0]);
});

/** @listens change */
fileInput.addEventListener('change', (e) => {
    const files = e.target.files;
    if (files.length > 0) chargerFichier(files[0]);
});

/**
 * Enregistre le fichier en mémoire et met à jour l'état de l'interface.
 * @param {File} file - Objet fichier récupéré depuis l'interface.
 * @returns {void}
 */
function chargerFichier(file) {
    // ÉTAPE DE SÉCURITÉ : On vérifie l'extension avant de continuer
    if (!estExcelValide(file)) {
        // Si le fichier est invalide, on réinitialise l'input et on s'arrête
        fileInput.value = "";
        return;
    }
    window.fichierSource = file;

    const fileNameSpan = document.getElementById('file-name');
    const fileInfoArea = document.getElementById('file-info');

    if (fileNameSpan && fileInfoArea) {
        fileNameSpan.textContent = file.name;
        fileInfoArea.classList.remove('hidden');
        dropArea.classList.add('hidden');
    }
}

/**
 * MODULE 2 : TRAITEMENT DES DONNÉES EXCEL
 * Orchestre la lecture du binaire et la conversion en objet exploitable.
 */

/**
 * Lit le binaire du fichier Excel et extrait les données de l'onglet cible.
 * @async
 * @returns {Promise<void>}
 */
async function traiterFichierExcel() {
    /** @type {File} */
    const file = window.fichierSource;
    if (!file) return;

    const reader = new FileReader();

    reader.onload = (e) => {
        try {
            /** @type {Uint8Array} */
            const data = new Uint8Array(e.target.result);

            // Lecture du classeur via la librairie XLSX
            const workbook = XLSX.read(data, { type: 'array' });

            /** @const {string} Nom de l'onglet source dans le fichier Ramery */
            const sheetName = workbook.SheetNames.find(name => name === "Liste Plan & NdC" || name === "Liste des livrables");
            const worksheet = workbook.Sheets[sheetName];

            if (!worksheet) {
                alert(`❌ Erreur d'extraction des données.

Le fichier doit impérativement contenir l'un de ces deux onglets :
- "Liste Plan & NdC" (Ancien format)
- "Liste des livrables" (Nouveau format)

Veuillez vérifier le nom de l'onglet dans votre Excel et recommencez !`);
                resetInterfaceDepot();
                return;
            }

            /** @type {Array<Array<any>>} Conversion en matrice (Tableau de tableaux) */
            const rawData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

            if (rawData.length < 5) {
                alert(`❌Le fichier Excel semble vide ou mal formé.`);
                resetInterfaceDepot();
                return;
            }

            analyserContenuExcel(rawData);
        } catch (erreur) {
            alert(`❌ Erreur de lecture : ${erreur.message}`);
            console.error("[Excel Validation]", erreur);
            resetInterfaceDepot();
            return;
        }
    };

    reader.readAsArrayBuffer(file);
}

/**
 * Extrait les métadonnées du chantier et filtre les fiches techniques valides.
 * @param {Array<Array<any>>} data - Matrice de données issue de l'Excel.
 * @returns {void}
 */
function analyserContenuExcel(data) {
    /** @type {any[]} Première ligne contenant les métadonnées de l'en-tête */
    const headerRow = data[0] || [];

    // Extraction du Nom du Chantier (Recherche sur plage B1:H1)
    let nomChantier = "Chantier_Inconnu";
    for (let i = 1; i <= 7; i++) {
        if (headerRow[i] && headerRow[i].toString().trim() !== "") {
            nomChantier = headerRow[i].toString().trim();
            break;
        }
    }

    // Extraction du Numéro de Chantier (Recherche sur plage J1:L1)
    let numChantier = "000000";
    for (let i = 9; i <= 11; i++) {
        const val = headerRow[i];
        if (val && val.toString().trim() !== "") {
            const chiffresUniquement = val.toString().replace(/\D/g, '');
            if (chiffresUniquement !== "") {
                numChantier = chiffresUniquement;
                break;
            }
        }
    }

    // Génération de la date 
    const aujourdhui = new Date();
    const dateJour = aujourdhui.toLocaleDateString('fr-FR');

    // Extraction du nom du corps d'état
    let corpsEtat = "CVC-PB";
    if (data[3] && data[3][12]) {
        const valeurM4 = data[3][12].toString().replace("Corps d'état :", "").trim();
        if (valeurM4 !== "") corpsEtat = valeurM4;
    }

    // Extraction du numéro de lot 
    let numLot = "XX";
    if (data[2] && data[2][12]) {
        const valeurM3 = data[2][12].toString().replace("Lot n° :", "").trim();
        if (valeurM3 !== "") numLot = valeurM3;
    }

    // Extraction du nom du client
    let nomClient = "Client";
    if (data[0] && data[0][12]) {
        nomClient = data[0][12].toString().replace("Nom du client :", "").trim();
    }

    // Extraction de l'adresse du client
    let adresseClient = "Adresse client";
    if (data[1] && data[1][12]) {
        adresseClient = data[1][12].toString().replace("Adresse du client :", "").trim();
    }

    // Filtrage des fiches techniques et note de calcul
    /** @type {Array<{designation: string, reference: string}>} */
    // Fiches techniques
    const fichesExtract = [];
    // Notes de calcul 
    const notesCalculExtract = [];

    // Analyse itérative des lignes pour identifier les spécifications techniques
    data.forEach(ligne => {
        const designation = ligne[0] ? ligne[0].toString().trim().toLowerCase() : "";

        // --- LOGIQUE MULTI-FORMAT : RECHERCHE DE LA RÉFÉRENCE ---
        // Dans l'ancien Excel : Colonne C (index 2)
        // Dans le nouveau Excel : Colonne D (index 3)
        // On récupère les deux colonnes pour tester
        const refAncienFormat = ligne[2] ? ligne[2].toString().trim().toUpperCase() : "";
        const refNouveauFormat = ligne[3] ? ligne[3].toString().trim().toUpperCase() : "";

        // On détermine la référence valide (celle qui contient "ST-")
        let reference = "";
        if (refNouveauFormat.includes("ST-")) {
            reference = refNouveauFormat; // Priorité au nouveau format
        } else if (refAncienFormat.includes("ST-")) {
            reference = refAncienFormat; // Repli sur l'ancien format
        }
        // Critères métier : Présence de "ST-" en référence = Spécification technique
        const aMarqueurST = reference.includes("ST-");
        const contientMotCle = designation.includes("spéc") || designation.includes("fich");

        if (aMarqueurST && contientMotCle) {
            fichesExtract.push({
                designation: ligne[0].toString().trim(),
                reference: reference
            });
        }
        // Critères métier : Exlusion de "Spécification technique" et "Plan" = Note de calcul
        else if (designation !== "") {
            const commenceParSpecification = designation.startsWith("spécification technique");
            const commenceParPlan = designation.startsWith("plan");
            const estLigneEntete = (designation === "désignation");

            // Si elle ne commence NI par l'un NI par l'autre, récupération :
            if (!commenceParSpecification && !commenceParPlan && !estLigneEntete) {
                const codeNDC = ligne[3] ? ligne[3].toString().trim().toUpperCase() : "";

                notesCalculExtract.push({
                    designation: ligne[0].toString().trim(),
                    reference: codeNDC
                });
            }
        }
    });

    // Sauvegarde de la structure projet
    window.projetActif = {
        nom: nomChantier,
        numero: numChantier,
        client: nomClient,
        adresse: adresseClient,
        date: dateJour,
        lot: numLot,
        metier: corpsEtat,
        fiches: fichesExtract,
        notesCalcul: notesCalculExtract
    };

    genererStructureZip();
}

/**
 * MODULE 3 : GÉNÉRATION DE L'ARCHIVE ZIP
 * Construit l'arborescence de dossiers formatée dans un objet JSZip.
 */

/**
 * Génère les dossiers et sous-dossiers (master/old) pour chaque fiche technique.
 * @async
 * @returns {Promise<void>}
 */
async function genererStructureZip() {
    const projet = window.projetActif;
    if (!projet) return;

    // Choix de l'utilisateur : "ft", "ndc" ou "tout"
    const choix = document.querySelector('input[name="typeGeneration"]:checked').value;
    const fiches = choix !== "ndc" ? projet.fiches : [];
    const notesCalcul = choix !== "ft" ? projet.notesCalcul : [];
    const totalDocuments = fiches.length + notesCalcul.length;

    if (totalDocuments === 0) {
        const messages = {
            ft: "Aucune fiche technique valide n'a été détectée.",
            ndc: "Aucune note de calcul n'a été détectée.",
            tout: "Aucune fiche technique ni note de calcul n'a été détectée."
        };
        alert(messages[choix]);
        return;
    }

    // Les modèles nécessaires doivent être chargés
    if ((fiches.length > 0 && !window.templateFTBinaire) || (notesCalcul.length > 0 && !window.templateNDCBinaire)) {
        alert("Les modèles Word ne sont pas chargés. Attendez quelques secondes ou rechargez la page.");
        return;
    }

    const compteurs = {
        ft: { demande: choix !== "ndc", reussis: 0, echecs: 0 },
        ndc: { demande: choix !== "ft", reussis: 0, echecs: 0 }
    };
    const echecs = [];
    const doublons = [];
    const nomsFiches = new Set();
    const nomsNdc = new Set();

    // Action sur le bouton
    processBtn.disabled = true;
    processBtn.textContent = "Initialisation...";
    processBtn.style.backgroundSize = "0% 100%";

    const zip = new JSZip();

    // Les dossiers ne sont créés que s'ils vont recevoir des documents
    const dossierNotesCalcul = notesCalcul.length > 0 ? zip.folder("3-Notes de calculs") : null;
    /** @const {string} Nom de la racine de l'archive */
    const nomDossierRacine = "4-Matériels pour études";
    const dossierRacine = fiches.length > 0 ? zip.folder(nomDossierRacine) : null;

    for (let i = 0; i < fiches.length; i++) {
        const fiche = fiches[i];

        // Mise à jour de la barre de progression
        const progression = ((i + 1) / totalDocuments) * 100;
        processBtn.style.backgroundSize = `${progression}% 100%`;
        processBtn.textContent = "Génération en cours...";

        // Extraction de la référence courte (ex: ST-603)
        const indexST = fiche.reference.indexOf("ST-");
        const refCourte = indexST !== -1 ? fiche.reference.substring(indexST) : fiche.reference;

        // Nettoyage métier de la désignation (Suppression des préfixes/suffixes techniques)
        const desigNettoyee = fiche.designation
            .replace(/Spécification technique/gi, "")
            .replace(/\b(CLIM|CVC|VENT|EG|CH)\b/gi, "")
            .replace(/\s\s+/g, ' ')
            .trim();

        // Creation de l'arborescence 
        /** @type {string} Nom du dossier de la fiche (Format: "REF Désignation") */
        const nomVoulu = `${refCourte} ${desigNettoyee}`;
        const nomDossierFiche = nomUnique(nomVoulu, nomsFiches);
        if (nomDossierFiche !== nomVoulu) {
            doublons.push({ type: "Fiche technique", reference: refCourte, designation: nomDossierFiche });
        }

        // On cherche si le matériel est connu dans notre référentiel
        const infosMetier = trouverConfigurationMateriel(fiche.designation, REFERENTIEL_MATERIEL);

        // Préparation des données à injecter
        const donneesFiche = {
            numChantier: projet.numero,
            nomProjet: projet.nom,
            titreFiche: desigNettoyee,
            nomMateriel: desigNettoyee,
            complémentReference: infosMetier.ref,
            descriptifFiche: infosMetier.desc,
            reference: fiche.reference,
            nomClient: projet.client,
            adresseClient: projet.adresse,
            numLot: projet.lot,
            corpsEtat: projet.metier,
            dateJour: projet.date
        };

        try {
            const folderFiche = dossierRacine.folder(nomDossierFiche);
            folderFiche.folder("old");
            const folderMaster = folderFiche.folder("master");

            // Génération du Word ST
            const outDocument = genererDocument(window.templateFTBinaire, donneesFiche);
            folderMaster.file(`${nomDossierFiche}.docx`, outDocument);

            compteurs.ft.reussis++;
            console.log(`🚀 Succès : Document généré pour ${nomDossierFiche}`);

        } catch (erreur) {
            console.error(`❌ Erreur de génération pour ${nomDossierFiche} :`, erreur);
            compteurs.ft.echecs++;
            echecs.push({ type: "Fiche technique", reference: refCourte, designation: desigNettoyee, cause: causeLisible(erreur) });
        }

        await new Promise(resolve => setTimeout(resolve, 10));
    }
    // Génération du Word NDC
    for (let j = 0; j < notesCalcul.length; j++) {
        const ndc = notesCalcul[j];

        // Mise à jour de la barre de progression
        const progression = ((fiches.length + j + 1) / totalDocuments) * 100;
        processBtn.style.backgroundSize = `${progression}% 100%`;
        processBtn.textContent = "Génération en cours...";

        // Nettoyage de la désignation :
        const desigNdcNettoyee = ndc.designation
            .replace(/^Spécification technique/gi, "")
            .replace(/^Plan/gi, "")
            .replace(/\s\s+/g, ' ')
            .trim();

        const nomVoulu = `${ndc.reference} - ${desigNdcNettoyee}`;
        const nomFichierNdc = nomUnique(nomVoulu, nomsNdc);
        if (nomFichierNdc !== nomVoulu) {
            doublons.push({ type: "Note de calcul", reference: ndc.reference, designation: nomFichierNdc });
        }

        // Préparation des données à injecter dans le template unique
        const donneesNdC = {
            numChantier: projet.numero,
            nomProjet: projet.nom,
            titreFiche: desigNdcNettoyee,
            nomMateriel: desigNdcNettoyee,
            complémentReference: "",
            descriptifFiche: "",
            reference: ndc.reference,
            nomClient: projet.client,
            adresseClient: projet.adresse,
            numLot: projet.lot,
            corpsEtat: projet.metier,
            dateJour: projet.date
        };

        try {
            // Génération du document Word via ta fonction générique
            const outDocumentNdc = genererDocument(window.templateNDCBinaire, donneesNdC);

            // Enregistre dans le dossier "3-Notes de calculs"
            dossierNotesCalcul.file(`${nomFichierNdc}.docx`, outDocumentNdc);

            compteurs.ndc.reussis++;
            console.log(`🚀 Succès : Note de calcul générée pour ${nomFichierNdc}`);
        } catch (erreur) {
            console.error(`❌ Erreur de génération pour la NdC ${nomFichierNdc} :`, erreur);
            compteurs.ndc.echecs++;
            echecs.push({ type: "Note de calcul", reference: ndc.reference, designation: desigNdcNettoyee, cause: causeLisible(erreur) });
        }

        await new Promise(resolve => setTimeout(resolve, 5));
    }

    processBtn.textContent = "Compression du ZIP...";
    try {
        await finaliserExportZip(zip, "Dossier études");
    } catch (erreur) {
        console.error("❌ Erreur de compression du ZIP :", erreur);
        alert("❌ Le ZIP n'a pas pu être créé. Réessayez.");
        reinitialiserBouton();
        return;
    }

    afficherBilan({ compteurs, echecs, doublons });

    processBtn.style.backgroundSize = "100% 100%";

    // Le bouton "Terminé" reste cliquable : il ramène à la zone de dépôt
    processBtn.disabled = false;
    processBtn.dataset.termine = "oui";
    processBtn.title = "Revenir au dépôt de fichier";

    if (echecs.length > 0) {
        processBtn.classList.add('termine-erreurs');
        processBtn.textContent = "Terminé avec erreurs";
        return;
    }

    // Easter egg du vendredi =)
    const maintenant = new Date();
    const jour = maintenant.getDay();
    const heure = maintenant.getHours();

    if (jour === 5 && heure >= 12) {
        processBtn.textContent = "✅ Terminé ! Bon weekend !";
    } else {
        processBtn.textContent = "✅ Terminé !";
    }
}

/** Remet le bouton de génération dans son état initial. */
function reinitialiserBouton() {
    processBtn.disabled = false;
    delete processBtn.dataset.termine;
    processBtn.removeAttribute('title');
    processBtn.classList.remove('termine-erreurs');
    processBtn.textContent = "Générer le ZIP";
    processBtn.style.backgroundSize = "0% 100%";
}

/**
 * Convertit l'objet ZIP en BLOB et déclenche le téléchargement.
 * @async
 * @param {JSZip} zip - L'instance JSZip à compiler.
 * @param {string} nomFichier - Nom du fichier de sortie (sans extension).
 * @returns {Promise<void>}
 */
async function finaliserExportZip(zip, nomFichier) {
    const content = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE", // Force la compression au lieu du simple stockage
        compressionOptions: {
            level: 6 // Niveau de compression équilibré
        }
    });
    saveAs(content, `${nomFichier}.zip`);
}

/** * EVENT LISTENERS
 * Liaison des actions utilisateur aux fonctions métier.
 */
processBtn.addEventListener('click', () => {
    if (!processBtn.dataset.termine) {
        traiterFichierExcel();
        return;
    }
    // Génération terminée : retour au dépôt d'un nouveau fichier
    masquerBilan();
    reinitialiserBouton();
    resetInterfaceDepot();
    window.projetActif = null;
});

document.getElementById('btn-nouvelle').addEventListener('click', () => {
    masquerBilan();
    reinitialiserBouton();
});

// Ouverture des listes au clic (écrans tactiles) ; un clic ailleurs les referme
document.addEventListener('click', (e) => {
    document.querySelectorAll('.detail').forEach(bloc => {
        if (e.target.closest('.detail-titre')?.parentElement === bloc) {
            bloc.classList.toggle('ouvert');
        } else if (!bloc.contains(e.target)) {
            bloc.classList.remove('ouvert');
        }
    });
});

// EASTER EGG : DÉTECTEUR D'ÉNERVEMENT
let clicsRapides = 0;
let dernierClic = 0;

document.addEventListener('click', () => {
    const maintenant = Date.now();
    if (maintenant - dernierClic < 400) {
        clicsRapides++;
    } else {
        clicsRapides = 1;
    }
    dernierClic = maintenant;
    if (clicsRapides === 3) {
        alert("Hé, calme-toi coco ! Ça va bien se passer... 🧘‍♂️");
        clicsRapides = 0;
    }
});
