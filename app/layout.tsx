import type {Metadata} from 'next';
import './studio.css';
export const metadata:Metadata={title:'Cure Window — Resolution studio',description:'A clearer path from service failure to verified resolution.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
