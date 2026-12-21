import { resolveImageUrl } from '../utils/imageUpload.js';

export default function ProfileBanner({ url, className = '', children }) {
  const look = url
    ? 'bg-cover bg-center'
    : 'honeycomb-bg bg-gradient-to-r from-[#FFC933]/40 via-[#F59E0B]/30 to-[#E07A00]/25';
  const style = url
    ? { backgroundImage: `url(${JSON.stringify(resolveImageUrl(url))})` }
    : undefined;

  return (
    <div data-testid="profile-banner" className={`relative ${look} ${className}`} style={style}>
      {children}
    </div>
  );
}
