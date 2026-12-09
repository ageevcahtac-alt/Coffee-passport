export function DescriptorTags({ descriptors }: { descriptors: string[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {descriptors.map((descriptor) => (
        <li
          key={descriptor}
          className="rounded-full border border-powder-line bg-surface px-3 py-1.5
                     text-xs text-bordeaux font-body"
        >
          {descriptor}
        </li>
      ))}
    </ul>
  );
}
