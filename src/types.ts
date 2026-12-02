import type { LibraryScanSummary } from "./localLibrary.js";

export type DistributionType = "digital_only" | "digital_and_physical" | "physical_only" | "unknown";

export type BoothMusicSubCategory = "all" | "vocaloid" | "general" | "game";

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
  isDigital: boolean;
  distributionType: DistributionType;
  digitalPrice?: string;
  tags?: string[];
  trackCount?: number;
}

export interface BoothSearchResult {
  items: BoothMusicItem[];
  cached?: boolean;
  error?: string;
  libraryScan?: LibraryScanSummary;
}

export interface BoothTrackInfo {
  trackNumber: number;
  title: string;
  artist?: string;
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
  isDigitalAvailable: boolean;
  distributionType: DistributionType;
  digitalPrice?: string;
  digitalVariations: Array<{ name: string; price: number }>;
  physicalVariationsCount: number;
  tags: string[];
  tracks: BoothTrackInfo[];
  summary: string;
  recommendation: string;
  cached?: boolean;
  error?: string;
}
