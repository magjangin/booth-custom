export interface BoothMusicItem {
  id: string;
  title: string;
  price: string;
  numericPrice: number;
  isFree: boolean;
  shopName: string;
  shopUrl: string;
  itemUrl: string;
  thumbnailUrl?: string;
  category: string;
  isVocal: boolean;
  vocalType: "Vocaloid" | "Human" | "AI/SynthV" | "Instrumental" | "Unknown";
  hasOffVocal?: boolean;
}

export interface BoothSearchResult {
  items: BoothMusicItem[];
  cached?: boolean;
  error?: string;
}

export interface BoothItemDetail {
  url: string;
  title: string;
  price: string;
  shopName: string;
  descriptionSnippet: string;
  isVocal: boolean;
  vocalType: "Vocaloid" | "Human" | "AI/SynthV" | "Instrumental" | "Unknown";
  vocalClues: string[];
  hasOffVocal: boolean;
  audioFormats: string[];
  commercialUse: "Allowed" | "Prohibited" | "Conditional" | "CheckDescription";
  streamingUse: "Allowed" | "Prohibited" | "CheckDescription";
  creditRequirement: "Required" | "Optional" | "NotMentioned";
  termsClues: string[];
  summary: string;
  recommendation: string;
  cached?: boolean;
  error?: string;
}
