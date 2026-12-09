import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'Sid Railworks | Project control',description:'Private field operations and project records for the DRU–CMGR railway contract.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
