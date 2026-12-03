/* =========================================================
   RÉGLAGES DU SITE
   La liste des flux se trouve dans feeds.opml (à la racine).
   ========================================================= */
const CONFIG = {
  titre: "Veille cyber & réseaux",

  // Les articles qui contiennent un de ces mots sont mis en évidence
  // (titre ou résumé, majuscules/minuscules ignorées).
  motsSurveilles: [
    "zero-day", "0-day", "CVE", "ransomware", "rançongiciel",
    "fuite de données", "data breach", "exploit", "backdoor", "porte dérobée",
    "VPN", "Fortinet", "Cisco", "Ivanti", "Palo Alto", "OpenSSH", "Active Directory",
    "BGP", "DNS", "Wi-Fi", "NIS 2", "NIS2",
  ],

  // Nombre d'articles affichés avant le bouton « Afficher plus »
  parPage: 50,

  // Au-delà de ce délai sans actualisation, un avertissement s'affiche
  alerteAncienneteHeures: 4,
};
