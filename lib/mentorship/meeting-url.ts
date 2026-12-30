// Keep in sync with mentorship_private.normalize_meeting_url. Only approved meeting hosts.
const pattern=/^https:\/\/(meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[a-z0-9_-]+)|([a-z0-9-]+\.)?zoom\.us\/(j\/[0-9]+|my\/[a-z0-9_.-]+|wc\/join\/[0-9]+))\/?(\?[a-z0-9._~%+&=,-]+)?$/i;
export function normalizeMeetingUrl(input:string):string|null{
 let value=input.trim();
 if(/^(meet\.google\.com|([a-z0-9-]+\.)?zoom\.us)\//i.test(value))value="https://"+value;
 if(value.length>500||!pattern.test(value))return null;
 return "https://"+value.slice(8);
}
