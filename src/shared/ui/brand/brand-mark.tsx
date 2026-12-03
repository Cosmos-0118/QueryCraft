import Image from 'next/image';

type BrandMarkProps = {
  size?: number;
  className?: string;
};

export function BrandMark({ size = 28, className }: BrandMarkProps) {
  return (
    <Image
      src="/icons/icon-192.png"
      alt=""
      width={size}
      height={size}
      className={className ? `shrink-0 ${className}` : 'shrink-0'}
    />
  );
}
