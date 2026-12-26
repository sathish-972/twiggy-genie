export function answer(text: string) {
  const value = text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[.!।]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    /^(yes|yes please|yes place (the )?order|confirm|place my order|haan|han|haan ji|haan karo|haan kar do|haan order karo|hã|हाँ|हां|जी हाँ|जी हां|हाँ कर दो|हां कर दो|हाँ ऑर्डर करो|पुष्टि करें)$/u.test(
      value,
    )
  )
    return 'yes';
  if (/^(no|no thanks|stop|never mind|nahi|nahin|mat karo|नहीं|नही|मत करो)$/u.test(value)) return 'no';
  return 'other';
}
