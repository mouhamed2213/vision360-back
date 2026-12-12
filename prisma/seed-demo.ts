import 'dotenv/config';
import { AttributeType, ProductType, type Prisma } from '../src/generated/prisma/client.js';
import { createPrismaDatabase } from '../src/infrastructure/database/prisma.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error(
    'seed-demo.ts est strictement interdit lorsque NODE_ENV=production (jamais de faux produits en production).',
  );
}

interface DemoAttributeDef {
  sectorSlug: string;
  categorySlug: string;
  key: string;
  label: string;
  type: AttributeType;
  options?: string[];
  isFilterable: boolean;
  isRequired: boolean;
}

interface DemoProduct {
  sectorSlug: string;
  categorySlug: string;
  type: ProductType;
  name: string;
  slug: string;
  description: string;
  requiresShipping: boolean;
  isFeatured: boolean;
  attributes: Record<string, unknown>;
  imageUrl: string;
  imageAlt: string;
  variants: Array<{
    sku: string;
    label: string;
    priceXof: number;
    stockOnHand?: number;
    digitalAsset?: { storageRef: string; fileName: string };
  }>;
}

const DEMO_ATTRIBUTES: DemoAttributeDef[] = [
  {
    sectorSlug: 'mode',
    categorySlug: 'vetements',
    key: 'matiere',
    label: 'Matière',
    type: AttributeType.ENUM,
    options: ['Coton', 'Lin', 'Bazin', 'Denim'],
    isFilterable: true,
    isRequired: false,
  },
  {
    sectorSlug: 'mode',
    categorySlug: 'chaussures',
    key: 'couleur',
    label: 'Couleur',
    type: AttributeType.ENUM,
    options: ['Blanc', 'Noir', 'Marron', 'Beige'],
    isFilterable: true,
    isRequired: false,
  },
  {
    sectorSlug: 'high-tech',
    categorySlug: 'audio-accessoires',
    key: 'garantie_mois',
    label: 'Garantie (mois)',
    type: AttributeType.NUMBER,
    isFilterable: true,
    isRequired: false,
  },
  {
    sectorSlug: 'high-tech',
    categorySlug: 'informatique',
    key: 'garantie_mois',
    label: 'Garantie (mois)',
    type: AttributeType.NUMBER,
    isFilterable: true,
    isRequired: false,
  },
  {
    sectorSlug: 'alimentation',
    categorySlug: 'produits-locaux',
    key: 'origine',
    label: 'Origine',
    type: AttributeType.TEXT,
    isFilterable: true,
    isRequired: false,
  },
  {
    sectorSlug: 'alimentation',
    categorySlug: 'epicerie',
    key: 'bio',
    label: 'Agriculture biologique',
    type: AttributeType.BOOLEAN,
    isFilterable: true,
    isRequired: false,
  },
];

const DEMO_PRODUCTS: DemoProduct[] = [
  {
    sectorSlug: 'mode',
    categorySlug: 'vetements',
    type: ProductType.PHYSICAL,
    name: 'Chemise en lin sable Dakar',
    slug: 'chemise-lin-sable-dakar',
    description:
      'Chemise respirante 100 % lin naturel, coupe droite adaptée au climat de Dakar. Finitions soignées.',
    requiresShipping: true,
    isFeatured: true,
    attributes: { matiere: 'Lin' },
    imageUrl:
      'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Chemise en lin sable pliée',
    variants: [
      { sku: 'MOD-CHM-M', label: 'Taille M', priceXof: 22500, stockOnHand: 14 },
      { sku: 'MOD-CHM-L', label: 'Taille L', priceXof: 22500, stockOnHand: 9 },
      { sku: 'MOD-CHM-XL', label: 'Taille XL', priceXof: 24000, stockOnHand: 4 },
    ],
  },
  {
    sectorSlug: 'mode',
    categorySlug: 'chaussures',
    type: ProductType.PHYSICAL,
    name: 'Baskets urbaines cuir blanc',
    slug: 'baskets-urbaines-cuir-blanc',
    description:
      'Baskets basses en cuir souple avec semelle amortissante. Confortables au quotidien en ville.',
    requiresShipping: true,
    isFeatured: true,
    attributes: { couleur: 'Blanc' },
    imageUrl:
      'https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Paire de baskets urbaines en cuir blanc',
    variants: [
      { sku: 'MOD-BSK-41', label: 'Pointure 41', priceXof: 38000, stockOnHand: 8 },
      { sku: 'MOD-BSK-43', label: 'Pointure 43', priceXof: 38000, stockOnHand: 5 },
    ],
  },
  {
    sectorSlug: 'mode',
    categorySlug: 'accessoires',
    type: ProductType.PHYSICAL,
    name: 'Sac cabas en cuir camel',
    slug: 'sac-cabas-cuir-camel',
    description:
      'Sac cabas spacieux en cuir pleine fleur, idéal pour ordinateur 14 pouces et effets personnels.',
    requiresShipping: true,
    isFeatured: false,
    attributes: {},
    imageUrl:
      'https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Sac cabas en cuir camel',
    variants: [{ sku: 'MOD-SAC-01', label: 'Camel', priceXof: 45000, stockOnHand: 6 }],
  },
  {
    sectorSlug: 'maison',
    categorySlug: 'decoration',
    type: ProductType.PHYSICAL,
    name: 'Lampe de table céramique terre cuite',
    slug: 'lampe-table-ceramique-terre-cuite',
    description:
      'Lampe artisanale au pied en céramique mate et abat-jour en lin écru. Lumière douce et chaleureuse.',
    requiresShipping: true,
    isFeatured: true,
    attributes: {},
    imageUrl:
      'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Lampe de table design sur bureau',
    variants: [{ sku: 'MAI-LMP-01', label: 'Écru / Terracotta', priceXof: 29500, stockOnHand: 7 }],
  },
  {
    sectorSlug: 'maison',
    categorySlug: 'cuisine',
    type: ProductType.PHYSICAL,
    name: 'Cafetière piston verre borosilicate',
    slug: 'cafetiere-piston-verre-borosilicate',
    description:
      'Cafetière française 1 litre en verre résistant à la chaleur avec filtre inox double maille.',
    requiresShipping: true,
    isFeatured: false,
    attributes: {},
    imageUrl:
      'https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Cafetière à piston en verre',
    variants: [{ sku: 'MAI-CAF-1L', label: '1 Litre', priceXof: 16500, stockOnHand: 12 }],
  },
  {
    sectorSlug: 'maison',
    categorySlug: 'linge-de-maison',
    type: ProductType.PHYSICAL,
    name: 'Parure de lit coton percale ivoire',
    slug: 'parure-lit-coton-percale-ivoire',
    description:
      'Housse de couette et 2 taies en percale de coton 200 fils, fraîche et douce toute l’année.',
    requiresShipping: true,
    isFeatured: false,
    attributes: {},
    imageUrl:
      'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Linge de lit coton percale ivoire',
    variants: [
      { sku: 'MAI-LIN-220', label: '220 × 240 cm', priceXof: 42000, stockOnHand: 5 },
      { sku: 'MAI-LIN-240', label: '240 × 260 cm', priceXof: 48000, stockOnHand: 3 },
    ],
  },
  {
    sectorSlug: 'high-tech',
    categorySlug: 'audio-accessoires',
    type: ProductType.PHYSICAL,
    name: 'Casque Bluetooth ANC Studio',
    slug: 'casque-bluetooth-anc-studio',
    description:
      'Casque sans fil à réduction de bruit active, autonomie 35 heures, charge rapide USB-C.',
    requiresShipping: true,
    isFeatured: true,
    attributes: { garantie_mois: 12 },
    imageUrl:
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Casque audio sans fil noir',
    variants: [
      { sku: 'HTC-CSQ-BLK', label: 'Noir mat', priceXof: 59000, stockOnHand: 11 },
      { sku: 'HTC-CSQ-SND', label: 'Sable', priceXof: 59000, stockOnHand: 4 },
    ],
  },
  {
    sectorSlug: 'high-tech',
    categorySlug: 'smartphones',
    type: ProductType.PHYSICAL,
    name: 'Montre connectée Sport GPS',
    slug: 'montre-connectee-sport-gps',
    description: 'Suivi cardio, GPS intégré, notifications appels/WhatsApp et étanchéité 5 ATM.',
    requiresShipping: true,
    isFeatured: false,
    attributes: {},
    imageUrl:
      'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Montre connectée minimaliste',
    variants: [{ sku: 'HTC-MTR-01', label: 'Boîtier 44 mm', priceXof: 74500, stockOnHand: 6 }],
  },
  {
    sectorSlug: 'high-tech',
    categorySlug: 'informatique',
    type: ProductType.PHYSICAL,
    name: 'Clavier mécanique compact sans fil',
    slug: 'clavier-mecanique-compact-sans-fil',
    description:
      'Format 75 % AZERTY, switches tactiles silencieux, rétroéclairage blanc et double connexion Bluetooth/USB-C.',
    requiresShipping: true,
    isFeatured: false,
    attributes: { garantie_mois: 24 },
    imageUrl:
      'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Clavier mécanique compact sur bureau',
    variants: [{ sku: 'HTC-CLV-75', label: 'AZERTY Graphite', priceXof: 49500, stockOnHand: 7 }],
  },
  {
    sectorSlug: 'high-tech',
    categorySlug: 'informatique',
    type: ProductType.DIGITAL,
    name: 'Guide E-commerce & Marketing Digital au Sénégal (PDF)',
    slug: 'guide-ecommerce-senegal-pdf',
    description:
      'Livre numérique complet (140 pages) : lancer, vendre et livrer efficacement à Dakar. Téléchargement immédiat après paiement.',
    requiresShipping: false,
    isFeatured: false,
    attributes: { garantie_mois: 0 },
    imageUrl:
      'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Guide numérique e-commerce',
    variants: [
      {
        sku: 'DIG-GDE-2026',
        label: 'Édition 2026 (PDF)',
        priceXof: 9500,
        digitalAsset: {
          storageRef: 'digital/guide-ecommerce-senegal-2026.pdf',
          fileName: 'guide-ecommerce-senegal-2026.pdf',
        },
      },
    ],
  },
  {
    sectorSlug: 'alimentation',
    categorySlug: 'boissons',
    type: ProductType.PHYSICAL,
    name: 'Café Touba torréfié artisanal (500 g)',
    slug: 'cafe-touba-torrefie-artisanal-500g',
    description:
      'Mélange traditionnel arabica/robusta torréfié au Sénégal avec poivre de Selim (djar). Arôme intense et frais.',
    requiresShipping: true,
    isFeatured: true,
    attributes: {},
    imageUrl:
      'https://images.unsplash.com/photo-1559056199-641a0ac8b55e?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Grains de café torréfié artisanal',
    variants: [
      { sku: 'ALI-CAF-500', label: 'Moulu 500 g', priceXof: 4500, stockOnHand: 25 },
      { sku: 'ALI-CAF-1KG', label: 'Grains 1 kg', priceXof: 8500, stockOnHand: 15 },
    ],
  },
  {
    sectorSlug: 'alimentation',
    categorySlug: 'produits-locaux',
    type: ProductType.PHYSICAL,
    name: 'Miel pur de Casamance (500 ml)',
    slug: 'miel-pur-casamance-500ml',
    description:
      'Miel toutes fleurs récolté à froid en Casamance, non chauffé et 100 % naturel, pot en verre hermétique.',
    requiresShipping: true,
    isFeatured: false,
    attributes: { origine: 'Casamance, Sénégal' },
    imageUrl:
      'https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=900&q=80',
    imageAlt: 'Pot de miel artisanal doré',
    variants: [{ sku: 'ALI-MIE-500', label: 'Pot 500 ml', priceXof: 6500, stockOnHand: 18 }],
  },
];

async function main(): Promise<void> {
  const db = createPrismaDatabase();
  const prisma = db.client;

  try {
    const sectors = await prisma.sector.findMany({
      include: { categories: true },
    });

    const findCategory = (sectorSlug: string, categorySlug: string) => {
      const sector = sectors.find((s) => s.slug === sectorSlug);
      const category = sector?.categories.find((c) => c.slug === categorySlug);
      if (!category) {
        throw new Error(
          `Catégorie introuvable (${sectorSlug}/${categorySlug}). Exécutez d'abord "pnpm run db:seed".`,
        );
      }
      return category;
    };

    // 1. Définitions d'attributs par catégorie
    for (const attr of DEMO_ATTRIBUTES) {
      const category = findCategory(attr.sectorSlug, attr.categorySlug);
      await prisma.attributeDefinition.upsert({
        where: { categoryId_key: { categoryId: category.id, key: attr.key } },
        update: {
          label: attr.label,
          type: attr.type,
          ...(attr.options ? { options: attr.options } : {}),
          isFilterable: attr.isFilterable,
          isRequired: attr.isRequired,
        },
        create: {
          categoryId: category.id,
          key: attr.key,
          label: attr.label,
          type: attr.type,
          ...(attr.options ? { options: attr.options } : {}),
          isFilterable: attr.isFilterable,
          isRequired: attr.isRequired,
        },
      });
    }

    // 2. Produits, variantes, stocks, fichiers numériques et photos
    for (const item of DEMO_PRODUCTS) {
      const category = findCategory(item.sectorSlug, item.categorySlug);

      const product = await prisma.product.upsert({
        where: { slug: item.slug },
        update: {
          name: item.name,
          description: item.description,
          type: item.type,
          categoryId: category.id,
          requiresShipping: item.requiresShipping,
          isFeatured: item.isFeatured,
          isActive: true,
          attributes: item.attributes as Prisma.InputJsonValue,
        },
        create: {
          categoryId: category.id,
          type: item.type,
          name: item.name,
          slug: item.slug,
          description: item.description,
          requiresShipping: item.requiresShipping,
          isFeatured: item.isFeatured,
          isActive: true,
          attributes: item.attributes as Prisma.InputJsonValue,
        },
      });

      const existingImages = await prisma.productImage.count({ where: { productId: product.id } });
      if (existingImages === 0) {
        await prisma.productImage.create({
          data: {
            productId: product.id,
            cloudinaryPublicId: `demo/${item.slug}-0`,
            url: item.imageUrl,
            alt: item.imageAlt,
            position: 0,
          },
        });
      }

      for (const variantData of item.variants) {
        const variant = await prisma.productVariant.upsert({
          where: { sku: variantData.sku },
          update: {
            label: variantData.label,
            priceXof: variantData.priceXof,
            isActive: true,
          },
          create: {
            productId: product.id,
            sku: variantData.sku,
            label: variantData.label,
            priceXof: variantData.priceXof,
            isActive: true,
          },
        });

        if (item.type === ProductType.PHYSICAL && variantData.stockOnHand !== undefined) {
          await prisma.stockItem.upsert({
            where: { variantId: variant.id },
            update: {},
            create: {
              variantId: variant.id,
              onHand: variantData.stockOnHand,
              reserved: 0,
            },
          });
        }

        if (item.type === ProductType.DIGITAL && variantData.digitalAsset) {
          await prisma.digitalAsset.upsert({
            where: { variantId: variant.id },
            update: {
              storageRef: variantData.digitalAsset.storageRef,
              fileName: variantData.digitalAsset.fileName,
            },
            create: {
              variantId: variant.id,
              storageRef: variantData.digitalAsset.storageRef,
              fileName: variantData.digitalAsset.fileName,
            },
          });
        }
      }
    }

    console.log(
      `Seed démo exécuté avec succès : ${DEMO_ATTRIBUTES.length} attributs et ${DEMO_PRODUCTS.length} produits (avec vraies photos) prêts en base locale.`,
    );
  } finally {
    await db.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Échec du seed démo :', error);
  process.exit(1);
});
