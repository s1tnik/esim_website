import Image from 'next/image';
export function PaymentLogos() {
  return <span className="home-payment-logos" aria-label="МИР и СБП">
    <Image src="/images/leto/mir.webp" alt="МИР" width={44} height={24} loading="eager" />
    <Image src="/images/leto/sbp.webp" alt="СБП" width={44} height={24} loading="eager" />
  </span>;
}
