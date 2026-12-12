'use client';
import { useRouter } from 'next/navigation';
import { Tabs } from '@/components/ui/tabs';
import { accountHref, accountSection, type AccountSection } from '@/lib/account/navigation';
export function AccountTabs({section,children}:{section:AccountSection;children:React.ReactNode}) {
  const router=useRouter();
  return <Tabs value={section} onValueChange={value=>router.replace(accountHref(accountSection(value)),{scroll:false})} className="gap-6">{children}</Tabs>;
}
