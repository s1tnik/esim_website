import { jsonPrivate } from '@/lib/auth/http';
import { publicFaq } from '@/lib/content/public';
import { defaultFaqCategory, supportCategories } from '@/lib/support/constants';
import { supportEnabled, scheduleSettings } from '@/lib/support/service';
import { supportAvailability } from '@/lib/support/schedule';
import { getDb } from '@/lib/db/client';
export async function GET(){const faq=await publicFaq();return jsonPrivate({enabled:supportEnabled(),mode:'manual',categories:Object.entries(supportCategories).map(([id,label])=>({id,label,items:faq.items.filter(i=>(i.category??defaultFaqCategory(i.id))===id)})),availability:process.env.DATABASE_URL?supportAvailability(await scheduleSettings(getDb())):null});}
