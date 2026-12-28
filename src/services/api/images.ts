// Card images of memora-api (src/images/images.routes.ts). The download has no institution, like /sync/pull.
import { type DownloadedFile, request } from './client';

export const imagesApi = {
  /** The body is the file itself. The same image again gives the one already saved. */
  upload: (accessToken: string, institutionId: number, file: DownloadedFile) =>
    request<{ image: { imageId: string } }>(`/institutions/${institutionId}/images`, { method: 'POST', file, token: accessToken }),
  download: (accessToken: string, imageId: string) => request<DownloadedFile>(`/images/${imageId}`, { token: accessToken, as: 'file' }),
};
