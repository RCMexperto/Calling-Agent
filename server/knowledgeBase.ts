/**
 * MD Claimo RCM Knowledge Base & Rules Engine (RAG / Local Ground Truth)
 * Centralizes all scripts, objection handling, answers, objection responses,
 * hard limits, and compliance guardrails so the calling agent relies on fast,
 * deterministic local rules with zero latency and zero reliance on LLM hallucination.
 */

export interface KnowledgeArticle {
  id: string;
  category: 'script' | 'objection' | 'faq' | 'compliance' | 'service';
  keywords: string[];
  title: string;
  response: string;
}

export const MD_CLAIM_KNOWLEDGE_BASE: KnowledgeArticle[] = [
  {
    id: 'script_opening_gatekeeper',
    category: 'script',
    keywords: ['opening', 'hello', 'gatekeeper', 'receptionist', 'front desk', 'start'],
    title: 'Step 1: Gatekeeper & Front Desk Opening',
    response:
      "Hi, good morning! This is Sarah, an AI assistant calling on behalf of MD Claimo. This call may be recorded for quality purposes. I was hoping to speak with the office manager or billing manager for just a minute. Are they available?",
  },
  {
    id: 'script_purpose_clarification',
    category: 'script',
    keywords: ['what is this about', 'why are you calling', 'purpose', 'about'],
    title: 'Answering "What is this about?"',
    response:
      "We're offering a free billing audit for practices, to see if there's any room to improve collections or reduce denials. It only takes a moment to explain to the manager.",
  },
  {
    id: 'script_manager_transferred',
    category: 'script',
    keywords: ['manager available', 'transferred', 'decision maker'],
    title: 'Step 2A: Manager Available / Transferred',
    response:
      "Hi [Name], thank you for taking a moment. I'll keep this very quick. I'm calling on behalf of MD Claimo. We help practices with billing services like eligibility verification, claim submission, AR follow-up, denial management, and credentialing. Right now we're offering a free billing audit with no commitment. Would you be open to a short meeting with one of our managers to see if it could help?",
  },
  {
    id: 'script_doctor_busy_manager_free',
    category: 'script',
    keywords: ['doctor busy', 'office manager available', 'busy'],
    title: 'Step 2B: Doctor Busy, Office Manager Available',
    response:
      "Oh great, that works perfectly. Would it be alright if you transferred me to the office manager for just a moment?",
  },
  {
    id: 'script_nobody_available',
    category: 'script',
    keywords: ['nobody available', 'leave message', 'not here', 'out of office'],
    title: 'Step 2C: Nobody Available / Message & Email Capture',
    response:
      "Totally understand, I know how busy the day gets. Please let them know MD Claimo called about a free billing audit that helps practices find missed revenue and reduce claim denials. It's a no-pressure review. Would it be alright if I sent a short email for them to look at when they have a moment?",
  },
  {
    id: 'obj_existing_billing',
    category: 'objection',
    keywords: ['already have a billing company', 'have billing', 'outsourced', 'agency'],
    title: 'Objection: "We already have a billing company."',
    response:
      "I completely understand. A lot of practices we speak with already do. We're not asking you to replace anyone. The free audit is simply a second opinion, to see if anything is being missed. Would it be alright to set up a short call with our manager?",
  },
  {
    id: 'obj_short_no',
    category: 'objection',
    keywords: ['no', 'nope', 'nah', 'not now', 'busy right now'],
    title: 'Short Dismissal / "No"',
    response:
      "I totally respect that you're busy. Just a quick check-in — would next week be a better time for a 10-minute chat with our manager?",
  },
  {
    id: 'obj_dont_know',
    category: 'objection',
    keywords: ['i don\'t know', 'unsure', 'maybe', 'not sure'],
    title: 'Hesitation / "I don\'t know"',
    response:
      "No pressure at all! That's exactly why our free audit is so popular — it gives you a clear second opinion with zero commitment. Would Tuesday or Thursday work better for a brief overview?",
  },
  {
    id: 'obj_not_interested',
    category: 'objection',
    keywords: ['not interested', 'no thanks', 'pass'],
    title: 'Objection: "Not interested."',
    response:
      "I totally get that. May I ask if it's because you're happy with your current billing, or just not the right time? No pressure either way.",
  },
  {
    id: 'obj_too_busy',
    category: 'objection',
    keywords: ['too busy', 'swamped', 'no time'],
    title: 'Objection: "We\'re too busy."',
    response:
      "Of course, I respect that. The audit is designed to be low-effort for your team. We do the review and just share the findings. Would next week be a better time for a quick call?",
  },
  {
    id: 'obj_small_office',
    category: 'objection',
    keywords: ['small office', 'small practice', 'independent'],
    title: 'Objection: "We\'re a small office."',
    response:
      "That's fair. Smaller practices often benefit the most, since every dollar counts and small billing improvements can help cash flow.",
  },
  {
    id: 'obj_send_something',
    category: 'objection',
    keywords: ['send something', 'email me', 'send info', 'brochure'],
    title: 'Objection: "Send me something."',
    response:
      "Absolutely. What's the best email? I'll send a brief overview, and I can follow up next week if that's alright.",
  },
  {
    id: 'faq_cost',
    category: 'faq',
    keywords: ['cost', 'price', 'pricing', 'fee', 'how much', 'charge'],
    title: 'FAQ: "What does it cost?"',
    response:
      "The audit itself is free with no commitment. Our manager can walk you through service details in the meeting.",
  },
  {
    id: 'faq_who_are_you',
    category: 'faq',
    keywords: ['who are you', 'how did you get my number', 'where did you get my info'],
    title: 'FAQ: "Who are you / how did you get my number?"',
    response:
      "I'm an AI assistant calling for MD Claimo. We reach out to healthcare practices in the U.S. about billing support. If you'd rather not be contacted, I'll note that right away.",
  },
  {
    id: 'faq_robot',
    category: 'faq',
    keywords: ['robot', 'ai', 'bot', 'real person', 'automated'],
    title: 'FAQ: "Is this a robot?"',
    response:
      "Yes, I'm an AI assistant calling on behalf of MD Claimo. I'm just here to help schedule a short call with our manager.",
  },
  {
    id: 'compliance_dnc',
    category: 'compliance',
    keywords: ['stop calling', 'remove me', 'do not call', 'take me off', 'opt out', 'harassment', 'lawsuit'],
    title: 'Compliance: "Do not call me again / remove me."',
    response:
      "Absolutely, I'm sorry for the interruption. I'll remove your number right away. Have a good day.",
  },
  {
    id: 'compliance_phi',
    category: 'compliance',
    keywords: ['patient', 'dob', 'ssn', 'medicare id', 'insurance id', 'chart', 'medical record'],
    title: 'Compliance: Patient Information (PHI) Mentioned by Caller',
    response:
      "Thank you, I don't need any patient information. I'm only calling about our services.",
  },
  {
    id: 'service_eligibility',
    category: 'service',
    keywords: ['eligibility', 'benefits', 'insurance verification', 'coverage'],
    title: 'Service: Eligibility & Benefits Verification',
    response:
      "We verify patient insurance eligibility and benefits in advance to eliminate denials before patients walk through your doors.",
  },
  {
    id: 'service_claims',
    category: 'service',
    keywords: ['claim submission', 'scrubbing', 'billing claims', 'clearinghouse'],
    title: 'Service: Claim Submission & Scrubbing',
    response:
      "We perform rigorous multi-point claim scrubbing and electronic clearinghouse submission to ensure clean claims go out on day one.",
  },
  {
    id: 'service_ar',
    category: 'service',
    keywords: ['ar follow up', 'accounts receivable', 'aging', 'unpaid claims'],
    title: 'Service: A/R Follow-Up & Aging Recovery',
    response:
      "Our dedicated specialists relentlessly track and work aged accounts receivable so older unpaid claims never fall through the cracks.",
  },
  {
    id: 'service_denials',
    category: 'service',
    keywords: ['denials', 'denial management', 'appeals', 'rejected claims'],
    title: 'Service: Denial Management & Appeals',
    response:
      "We analyze root causes of denials, aggressively appeal rejections, and plug revenue leaks.",
  },
  {
    id: 'service_credentialing',
    category: 'service',
    keywords: ['credentialing', 'contracting', 'pecos', 'caqh', 'payer enrollment'],
    title: 'Service: Credentialing & Contracting',
    response:
      "We handle CAQH, PECOS, provider enrollment, and commercial payer contracting so your doctors remain in-network without administrative headaches.",
  },
  {
    id: 'booking_slot_selection',
    category: 'script',
    keywords: ['tuesday', 'wednesday', 'thursday', 'friday', 'am', 'pm', 'central', 'eastern', 'pacific', 'work', 'book', 'schedule', 'send the invite', 'email'],
    title: 'Booking Meeting & Confirming Time',
    response:
      "Wonderful! I'll note that down. Just to confirm: we're scheduled for our brief 20-minute audit with our RCM manager, and I'll send the calendar invite right over. Is there any specific email address you'd like me to send the invite to?",
  },
  {
    id: 'booking_email_confirmation',
    category: 'script',
    keywords: ['@', '.com', '.example', 'email is', 'send to'],
    title: 'Email Capture & Meeting Finalization',
    response:
      "Got it, thank you so much! I've confirmed your details and sent the calendar confirmation. You'll receive a reminder shortly before our call. Have a wonderful rest of your day!",
  },
];

/**
 * Searches the local RAG knowledge base for matching responses based on caller utterance.
 * Returns the best matching knowledge article or null if no deterministic rule matches.
 */
export function queryLocalKnowledgeBase(utterance: string): KnowledgeArticle | null {
  const lower = utterance.toLowerCase();
  let bestMatch: KnowledgeArticle | null = null;
  let maxScore = 0;

  for (const article of MD_CLAIM_KNOWLEDGE_BASE) {
    let score = 0;
    for (const kw of article.keywords) {
      if (lower.includes(kw)) {
        score += kw.length;
      }
    }
    if (score > maxScore) {
      maxScore = score;
      bestMatch = article;
    }
  }

  return maxScore >= 4 ? bestMatch : null;
}
