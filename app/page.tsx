import Workspace from './workspace';
import {requireChatGPTUser} from './chatgpt-auth';
import {access} from '../lib/access';
export const dynamic='force-dynamic';
export default async function Page(){
 await requireChatGPTUser('/');
 try{await access();}catch{return <main className="access-screen"><h1>Project access required</h1><p>Your account has not been assigned a project role. Ask the project owner to add your signed-in email.</p><a className="button" href="/signout-with-chatgpt?return_to=%2F" target="_top">Use another account</a></main>;}
 return <Workspace/>;
}
