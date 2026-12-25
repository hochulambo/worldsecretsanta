import {
  TOYS_FOR_TOTS_CRYPTO_PAGE,
  TOYS_FOR_TOTS_SOL_ADDRESS,
  TOYS_FOR_TOTS_SOURCE_URL,
  TOYS_FOR_TOTS_WISH_ID,
} from "./config";

export type CharityCard = {
  id: string;
  name: string;
  blurb: string;
  website: string;
  donationUrl: string;
  onSite: boolean;
  sourceUrl: string | null;
  address: string | null;
};

export const CHARITY_CARDS: CharityCard[] = [
  {
    id: TOYS_FOR_TOTS_WISH_ID,
    name: "Marine Toys for Tots Foundation",
    blurb: "Toys for children at Christmas.",
    website: "https://www.toysfortots.org",
    donationUrl: TOYS_FOR_TOTS_CRYPTO_PAGE,
    onSite: true,
    sourceUrl: TOYS_FOR_TOTS_SOURCE_URL,
    address: TOYS_FOR_TOTS_SOL_ADDRESS,
  },
  {
    id: "charity-save-the-children",
    name: "Save the Children",
    blurb: "Programs for children.",
    website: "https://www.savethechildren.org",
    donationUrl: "https://support.savethechildren.org/site/SPageNavigator/donation__crypto.html",
    onSite: false,
    sourceUrl: null,
    address: null,
  },
  {
    id: "charity-make-a-wish",
    name: "Make-A-Wish International",
    blurb: "Wishes for children with critical illnesses.",
    website: "https://worldwish.org",
    donationUrl: "https://worldwish.org/get-involved/other-ways-to-support/donate-crypto/",
    onSite: false,
    sourceUrl: null,
    address: null,
  },
  {
    id: "charity-wfp-usa",
    name: "World Food Program USA",
    blurb: "Food assistance for people facing hunger.",
    website: "https://wfpusa.org",
    donationUrl: "https://wfpusa.org/ways-to-give/crypto",
    onSite: false,
    sourceUrl: null,
    address: null,
  },
  {
    id: "charity-international-medical-corps",
    name: "International Medical Corps",
    blurb: "Emergency medical care after disasters and conflict.",
    website: "https://internationalmedicalcorps.org",
    donationUrl: "https://internationalmedicalcorps.org/donate-cryptocurrency/",
    onSite: false,
    sourceUrl: null,
    address: null,
  },
];
