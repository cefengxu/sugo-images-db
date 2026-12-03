export type StockProvider = 'pexels' | 'unsplash';

export type StockSearchResultItem = {
  provider: StockProvider;
  title: string;
  image: string;
  thumbnail: string;
  pageUrl: string;
  author: string;
  authorUrl: string;
  width: number;
  height: number;
  downloadLocation?: string;
};
