export function CountryFlag({code,className=''}:{code:string;className?:string}){
 if(['CS','AN'].includes(code.toUpperCase()))return <span className={`country-flag-image ${className}`} aria-hidden="true">🌐</span>;
 const normalized=code.toLowerCase();if(!/^[a-z]{2}$/.test(normalized))return null;
 return <img className={`country-flag-image ${className}`} src={`/images/flags/${normalized}.svg`} alt="" aria-hidden="true" width={48} height={36}/>;
}
