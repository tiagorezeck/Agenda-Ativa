import { handleWhatsAppRequest } from '../../server/whatsappHandler';

export default async function handler(req: any, res: any) {
  const routeParam = req.query?.route;
  const subPath = Array.isArray(routeParam)
    ? routeParam.join('/')
    : typeof routeParam === 'string'
      ? routeParam
      : '';

  return handleWhatsAppRequest(req, res, subPath);
}
