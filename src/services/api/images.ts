// Card images of memora-api (src/images/images.routes.ts). The route has no institution, like /sync/pull.
import { type DownloadedFile, request } from './client';

export const imagesApi = {
  download: (accessToken: string, imageId: string) => request<DownloadedFile>(`/images/${imageId}`, { token: accessToken, as: 'file' }),
};
