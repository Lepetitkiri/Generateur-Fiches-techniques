/**
 * Réinitialise l'interface de dépôt en cas d'erreur.
 * On utilise 'export' pour rendre la fonction disponible ailleurs.
 */
export function resetInterfaceDepot() {
    const fileNameSpan = document.getElementById('file-name');
    const fileInfoArea = document.getElementById('file-info');
    const dropArea = document.getElementById('drop-area');
    const fileInput = document.getElementById('fileInput');

    if (fileInfoArea) fileInfoArea.classList.add('hidden');
    if (dropArea) dropArea.classList.remove('hidden');

    // SÉCURITÉ & NETTOYAGE : 
    if (fileNameSpan) fileNameSpan.textContent = "";
    if (fileInput) fileInput.value = "";

    window.fichierSource = null;
}


/**
 * RECHERCHE DE CORRESPONDANCE TECHNIQUE (MATCH)
 * Parcourt le référentiel pour trouver un matériel basé sur un mot-clé.
 * @param {string} designationExcel - La désignation brute issue de l'Excel.
 * @param {Array} referentiel - Le tableau REFERENTIEL_MATERIEL importé depuis ressources.
 * @returns {Object} 
 */
export function trouverConfigurationMateriel(designationExcel, referentiel) {
    // 1. Sécurisation : si la désignation est vide
    if (!designationExcel) {
        return {
            ref: "",
            desc: "Descriptif produit :"
        };
    }

    // Passage en minuscules
    const texteNettoye = designationExcel.toLowerCase();

    // Recherche de l'élément correspondant
    const correspondance = referentiel.find(materiel => {
        const mot = materiel.motCle.toLowerCase();
        return texteNettoye.includes(mot);
    });

    // Retour des données trouvées ou valeurs de secours (Fallback)
    if (correspondance) {
        return {
            ref: correspondance.refConforme,
            desc: correspondance.descriptif
        };
    } else {
        return {
            ref: "",
            desc: "Descriptif produit :"
        };
    }
}


/**
 * GÉNÉRATION DE DOCUMENT WORD
 * Prend un template binaire et un objet de données pour retourner un fichier Word (Blob).
 * @param {ArrayBuffer} templateBinaire - Le contenu du fichier .docx source.
 * @param {Object} donnees - Les balises à remplacer (ex: donneesFiche).
 * @returns {Blob} - Le fichier final prêt à être mis dans le ZIP.
 */
export function genererDocument(templateBinaire, donnees) {
    try {
        // Chargement du binaire dans PizZip
        const zip = new window.PizZip(templateBinaire);

        // Configuration Docxtemplater sur le zip
        const doc = new window.docxtemplater(zip, {
            paragraphLoop: true,
            linebreaks: true,
        });

        // Injection des données et rendu du document
        doc.setData(donnees);
        doc.render();

        // Généreration du fichier binaire final (Blob)
        return doc.getZip().generate({
            type: "blob",
            mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
    } catch (erreur) {
        const errorDetails = {
            message: erreur.message,
            name: erreur.name,
            properties: erreur.properties,
            stack: erreur.stack
        };
        throw errorDetails;
    }
}


/**
 * Rend un nom unique en ajoutant (2), (3)... sans tenir compte de la casse (comme Windows).
 * @param {string} nom
 * @param {Set<string>} nomsUtilises - Noms déjà pris, complété par la fonction.
 * @returns {string}
 */
export function nomUnique(nom, nomsUtilises) {
    let candidat = nom;
    for (let n = 2; nomsUtilises.has(candidat.toLowerCase()); n++) {
        candidat = `${nom} (${n})`;
    }
    nomsUtilises.add(candidat.toLowerCase());
    return candidat;
}

/**
 * Traduit une erreur de génération en message lisible.
 * @param {Object} erreur
 * @returns {string}
 */
export function causeLisible(erreur) {
    const erreurModele = erreur?.name === "TemplateError" || erreur?.properties?.errors;
    return erreurModele ? "Balise incorrecte dans le modèle Word" : "Erreur pendant la création du document";
}

/** Remplit une liste repliée (titre + bulle) ; la masque si elle est vide. */
function remplirDetail(id, titre, elements) {
    const bloc = document.getElementById(id);
    bloc.classList.toggle('hidden', elements.length === 0);
    bloc.classList.remove('ouvert');
    bloc.querySelector('.detail-titre').textContent = titre;

    // textContent uniquement : les valeurs proviennent du fichier Excel
    bloc.querySelector('.detail-bulle').replaceChildren(...elements.map(element => {
        const div = document.createElement('div');
        div.className = 'detail-element';
        const entete = document.createElement('strong');
        entete.textContent = [element.type, element.reference].filter(Boolean).join(' · ');
        const designation = document.createElement('span');
        designation.textContent = element.designation;
        div.append(entete, designation);
        if (element.cause) {
            const cause = document.createElement('span');
            cause.className = 'detail-cause';
            cause.textContent = element.cause;
            div.append(cause);
        }
        return div;
    }));
}

/**
 * Affiche le bilan à la place du choix des documents.
 * @param {Object} bilan
 * @param {{ft: {demande: boolean, reussis: number, echecs: number}, ndc: {demande: boolean, reussis: number, echecs: number}}} bilan.compteurs
 * @param {Array<Object>} bilan.echecs
 * @param {Array<Object>} bilan.doublons
 */
export function afficherBilan({ compteurs, echecs, doublons }) {
    const remplirLigne = (id, reussis, nbEchecs) => {
        const cellules = document.getElementById(id).cells;
        cellules[1].textContent = reussis;
        cellules[2].textContent = nbEchecs;
        cellules[2].classList.toggle('en-echec', nbEchecs > 0);
    };

    for (const type of ['ft', 'ndc']) {
        document.getElementById(`ligne-${type}`).classList.toggle('hidden', !compteurs[type].demande);
        remplirLigne(`ligne-${type}`, compteurs[type].reussis, compteurs[type].echecs);
    }
    remplirLigne('ligne-total',
        compteurs.ft.reussis + compteurs.ndc.reussis,
        compteurs.ft.echecs + compteurs.ndc.echecs);

    const pluriel = (n) => n > 1 ? "s" : "";
    remplirDetail('detail-echecs', `⚠️ ${echecs.length} document${pluriel(echecs.length)} en échec`, echecs);
    remplirDetail('detail-doublons', `${doublons.length} doublon${pluriel(doublons.length)} renommé${pluriel(doublons.length)}`, doublons);

    document.getElementById('choix-generation').classList.add('hidden');
    document.getElementById('resultat-generation').classList.remove('hidden');
    document.getElementById('btn-nouvelle').classList.remove('hidden');
}

/** Réaffiche le choix des documents à la place du bilan. */
export function masquerBilan() {
    document.getElementById('choix-generation').classList.remove('hidden');
    document.getElementById('resultat-generation').classList.add('hidden');
    document.getElementById('btn-nouvelle').classList.add('hidden');
}
