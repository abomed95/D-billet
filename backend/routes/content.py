"""
Public content routes used by the marketing and SEO pages.
"""
from datetime import date

from fastapi import APIRouter, HTTPException

from config import db

router = APIRouter(tags=["Public Content"])

DEFAULT_TERMS_CONTENT = """# Conditions d'utilisation
## 1. Objet
D-Billet est une plateforme de réservation en ligne pour les événements, le train et le ferry à Djibouti.

## 2. Accès à la plateforme
L'accès à certains services peut nécessiter la création d'un compte ou l'identification de l'utilisateur. L'utilisateur s'engage à fournir des informations exactes et à jour.

## 3. Réservation et disponibilité
Les billets, places et traversées sont proposés sous réserve de disponibilité. Une réservation n'est considérée comme valide qu'après confirmation du paiement et émission du billet.

## 4. Paiement
Le paiement s'effectue avec les moyens affichés sur la page de paiement au moment de la commande. Le client vérifie les informations de sa commande avant validation.

## 5. Billet numérique et QR code
Chaque billet émis contient les informations essentielles de la réservation ainsi qu'un QR code unique. Le billet doit être conservé par l'utilisateur et présenté lors du contrôle ou de l'embarquement.

## 6. Annulation, modification et remboursement
Les conditions d'annulation, de modification ou de remboursement dépendent du service réservé, de l'organisateur ou de l'opérateur concerné. Certaines commandes peuvent être non remboursables une fois confirmées.

## 7. Contrôle et pièce d'identité
L'organisateur, l'opérateur de transport ou le personnel autorisé peut demander le billet et une pièce d'identité afin de vérifier la validité de l'accès.

## 8. Responsabilité
D-Billet met en œuvre les moyens raisonnables pour assurer la disponibilité de la plateforme et la fiabilité des informations diffusées. Toutefois, certaines informations restent de la responsabilité des organisateurs et opérateurs partenaires.

## 9. Support client
Pour toute question relative à une réservation, un paiement ou un billet, contactez D-Billet à contact@d-billet.com ou au +253 77 69 48 12.
"""

DEFAULT_LEGAL_PAGES = {
    "mentions": {
        "title": "Mentions légales",
        "content": """# Mentions légales
## Éditeur
Le site D-Billet est exploité pour la commercialisation de billets et de réservations en ligne à Djibouti.

## Contact
Email : contact@d-billet.com
Téléphone : +253 77 69 48 12

## Responsabilité
D-Billet met en oeuvre les moyens raisonnables pour assurer la disponibilité du service et la fiabilité des informations diffusées par les organisateurs et opérateurs partenaires.
""",
    },
    "cgv": {
        "title": "Conditions générales de vente",
        "content": """# Conditions générales de vente
## Tarifs
Les prix affichés sur D-Billet sont indiqués en franc djiboutien, sauf mention contraire.

## Confirmation de commande
Une commande est considérée comme validée une fois le paiement confirmé et le billet émis.

## Contrôle
Le billet et le justificatif d'identité peuvent être demandés lors du contrôle d'accès ou de l'embarquement.

## Réclamations
Toute demande relative à une commande doit être transmise au support D-Billet avec les références utiles.
""",
    },
    "privacy": {
        "title": "Politique de confidentialité",
        "content": """# Politique de confidentialité
## Données collectées
D-Billet collecte les informations nécessaires à la création de compte, à la réservation et au support client.

## Finalités
Les données servent à émettre les billets, vérifier les paiements, contacter les voyageurs ou participants et assurer la sécurité de la plateforme.

## Conservation
Les données sont conservées pendant la durée nécessaire aux obligations contractuelles, comptables et de support.

## Contact
Pour exercer vos droits ou poser une question sur vos données, contactez contact@d-billet.com.
""",
    },
    # Restates rules already published in the terms (section 6) and on the ferry
    # page. Admins can replace it through settings.legal_pages.refund.
    "refund": {
        "title": "Annulation et remboursement",
        "content": """# Annulation et remboursement
## Règle générale
Les conditions d'annulation, de modification ou de remboursement dépendent du service réservé, de l'organisateur ou de l'opérateur concerné. Certaines commandes peuvent être non remboursables une fois confirmées.

## Ferry
Les billets de ferry ne sont ni remboursables ni échangeables.

## Paiement non confirmé
Une réservation dont le paiement n'est pas confirmé ne donne lieu à aucun billet. Si votre compte a été débité sans que vous receviez de billet, contactez le support avec votre référence de paiement.

## Faire une demande
Écrivez à contact@d-billet.com ou appelez le +253 77 69 48 12 en indiquant la référence de votre billet.
""",
    },
    "support": {
        "title": "Support client",
        "content": """# Support client
## Assistance
L'équipe D-Billet accompagne les clients pour les billets, réservations, paiements et accès aux événements.

## Disponibilité
Le support traite les demandes dans les meilleurs délais selon la disponibilité des équipes.

## Coordonnées
Email : contact@d-billet.com
Téléphone : +253 77 69 48 12
""",
    },
}

def _read_platform_text(settings: dict, *keys: str) -> str | None:
    for key in keys:
        value = settings.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def _normalize_testimonial(document: dict) -> dict:
    return {
        "author": document.get("author") or document.get("author_name") or "Client D-Billet",
        "role": document.get("role") or document.get("author_role") or "Utilisateur",
        "content": document.get("content") or "",
        "rating": document.get("rating"),
        "avatar_url": document.get("avatar_url"),
    }


def _normalize_news(document: dict) -> dict:
    return {
        "title": document.get("title") or "Actualité D-Billet",
        "excerpt": document.get("excerpt") or document.get("content") or "",
        "content": document.get("content") or document.get("excerpt") or "",
        "image_url": document.get("image_url"),
    }


@router.get("/testimonials")
async def get_public_testimonials():
    """Real testimonials only: an empty list when none was collected."""
    testimonials = await db.testimonials.find({}, {"_id": 0}).sort("created_at", -1).to_list(6)
    return [_normalize_testimonial(testimonial) for testimonial in testimonials]


@router.get("/news")
async def get_public_news():
    news_items = await db.news.find({}, {"_id": 0}).sort("created_at", -1).to_list(6)
    return [_normalize_news(item) for item in news_items]


@router.get("/terms")
async def get_public_terms():
    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0}) or {}
    content = _read_platform_text(settings, "terms_content", "terms") or DEFAULT_TERMS_CONTENT

    return {
        "title": "Conditions d'utilisation",
        "content": content,
        "last_updated": settings.get("updated_at") or date.today().isoformat(),
    }


@router.get("/legal/{page}")
async def get_public_legal_page(page: str):
    page_key = page.lower()
    if page_key not in DEFAULT_LEGAL_PAGES:
        raise HTTPException(status_code=404, detail="Page légale non trouvée")

    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0}) or {}
    default_page = DEFAULT_LEGAL_PAGES[page_key]
    legal_pages = settings.get("legal_pages") if isinstance(settings.get("legal_pages"), dict) else {}
    stored_page = legal_pages.get(page_key) if isinstance(legal_pages.get(page_key), dict) else {}

    content = (
        stored_page.get("content")
        or (
            _read_platform_text(settings, "legal_content", "legal")
            if page_key == "mentions"
            else None
        )
        or default_page["content"]
    )
    title = stored_page.get("title") or default_page["title"]

    return {
        "title": title,
        "content": content,
        "last_updated": settings.get("updated_at") or date.today().isoformat(),
    }
