import { AppShell } from '@components/layout/AppShell'
import { PORTALS } from '@lib/constants/portals.constants'

/** بوابة أمانة بغداد — دور مستقل وخدمات خرائط محصورة في RPCs خاصة. */
export default function BaghdadAmanahPortal() {
  return <AppShell portal={PORTALS.BAGHDAD_AMANAH} />
}
