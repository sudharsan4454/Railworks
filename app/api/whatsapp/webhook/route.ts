import {env} from 'cloudflare:workers';
import {handleWebhook} from '../../../../lib/whatsapp.mjs';
export const dynamic='force-dynamic';
export async function GET(request:Request){return handleWebhook(request,env);}
export async function POST(request:Request){return handleWebhook(request,env);}
