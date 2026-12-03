export type LegalSection = {
  id: string;
  title: string;
  body?: string[];
  bullets?: string[];
};

export type LegalPageContent = {
  badge: string;
  title: string;
  description: string;
  lastUpdated: string;
  sections: LegalSection[];
  related: {
    label: string;
    href: string;
  };
};

export const privacyContent: LegalPageContent = {
  badge: 'Data Protection',
  title: 'Privacy Policy',
  description:
    'This policy explains what QueryCraft collects, why we collect it, and how data is handled across local workspaces, browser storage, and optional AI features.',
  lastUpdated: 'December 3, 2026',
  related: {
    label: 'Terms of Service',
    href: '/terms',
  },
  sections: [
    {
      id: 'introduction',
      title: '1. Introduction',
      body: [
        'This Privacy Policy explains how QueryCraft collects, uses, stores, and protects information when you use the Service. QueryCraft is designed primarily as a local-first educational app, but some features may use server-side APIs, configured databases, cookies, or third-party AI services.',
      ],
    },
    {
      id: 'information-we-collect',
      title: '2. Information We Collect',
      body: [
        'Depending on the features you use, QueryCraft may store learning workspace content and AI analysis inputs. QueryCraft does not ask you to create an account or sign in.',
        'QueryCraft may also process browser storage data and request metadata when server-backed features are used.',
      ],
      bullets: [
        'Workspace content: SQL queries, schemas, query history, ER diagrams, normalization inputs, generated datasets, and settings.',
        'Optional AI inputs: table names, column names, dependencies, workflow state, and sample table data submitted for analysis.',
      ],
    },
    {
      id: 'how-we-use-information',
      title: '3. How We Use Information',
      body: [
        'We use information to provide database learning workflows, store local progress, run optional AI-assisted analysis, export user-requested outputs, diagnose errors, and protect the Service from misuse.',
      ],
    },
    {
      id: 'local-first-storage',
      title: '4. Local-First Storage',
      body: [
        'Many QueryCraft features store data directly in your browser using localStorage or sessionStorage. This may include workspace state, history, preferences, diagrams, generated tables, and learning artifacts.',
        'Local browser data stays on the device and browser profile where it was created unless you export it, import it elsewhere, synchronize it through browser or operating system features, or submit it to a server-backed feature.',
      ],
    },
    {
      id: 'cookies',
      title: '5. Cookies and Browser Storage',
      body: [
        'QueryCraft uses essential browser storage for workspace persistence and preferences such as the selected theme.',
        'QueryCraft does not intentionally use advertising cookies. Analytics, monitoring, or hosting logs may depend on the deployment environment.',
      ],
    },
    {
      id: 'ai-services',
      title: '6. AI Services Disclosure',
      body: [
        'If the optional AI-assisted normalization feature is enabled and you choose to use it, QueryCraft may send selected schema, dependency, workflow, and sample data to the configured AI provider. Do not submit sensitive, confidential, proprietary, regulated, or credential-like data to this feature unless your deployment is approved for that use.',
      ],
    },
    {
      id: 'data-security',
      title: '7. Data Security',
      body: [
        'QueryCraft includes security measures appropriate to its local-first educational design. No system can guarantee absolute security, and browser storage can be exposed if your device, browser profile, extensions, or operating system are compromised.',
      ],
      bullets: [
        'Workspace data is stored locally in your browser and is not sent to a server unless you use an optional server-backed feature.',
        'SQL sandbox execution is designed for in-browser SQLite practice rather than direct production database access.',
      ],
    },
    {
      id: 'data-sharing',
      title: '8. Data Sharing',
      body: [
        'We do not sell your personal information. Information may be shared with AI providers when you intentionally use AI features, with hosting or service providers needed to operate the Service, or when required by law or to protect rights and safety.',
      ],
    },
    {
      id: 'data-retention',
      title: '9. Data Retention',
      body: [
        'Workspace data remains in browser storage until you clear site data, reset the browser profile, or remove the data manually.',
      ],
    },
    {
      id: 'your-rights',
      title: '10. Your Choices and Rights',
      body: [
        'You can view, export, or delete your local workspace data by clearing site data in your browser, and you can avoid optional AI features entirely.',
      ],
    },
    {
      id: 'childrens-privacy',
      title: "11. Children's Privacy",
      body: [
        'QueryCraft is intended for students, teachers, and learners using the Service in permitted educational contexts. If a deployment is used by minors, the responsible institution, teacher, parent, or guardian must ensure compliance with applicable consent, privacy, and education laws.',
      ],
    },
    {
      id: 'changes',
      title: '12. Changes to This Policy',
      body: [
        'We may update this Privacy Policy periodically. Updates will be posted with a revised last updated date. Continued use of QueryCraft after changes are posted means you accept the updated policy.',
      ],
    },
  ],
};

export const termsContent: LegalPageContent = {
  badge: 'Legal Document',
  title: 'Terms of Service',
  description:
    'Please review these terms before using QueryCraft. They explain acceptable usage, educational use, and service boundaries.',
  lastUpdated: 'December 3, 2026',
  related: {
    label: 'Privacy Policy',
    href: '/privacy',
  },
  sections: [
    {
      id: 'acceptance',
      title: '1. Acceptance of Terms',
      body: [
        'By accessing or using QueryCraft, you agree to be bound by these Terms of Service. If you do not agree to these Terms, do not use the Service.',
      ],
    },
    {
      id: 'description',
      title: '2. Description of Service',
      body: [
        'QueryCraft is an educational database learning platform. It provides tools for practicing SQL, relational algebra, tuple relational calculus, ER diagramming, database normalization, and synthetic table generation.',
        'Most learning features are local-first and run in the browser. Some features use server-side API routes, including seed dataset loading and optional AI-assisted normalization analysis. QueryCraft does not require an account or sign-in.',
      ],
    },
    {
      id: 'eligibility',
      title: '3. Eligibility',
      body: [
        'You may use QueryCraft only if you can comply with these Terms and all applicable laws, institutional rules, or classroom policies. If QueryCraft is provided by a teacher, institution, or organization, your access may also be subject to their rules.',
      ],
    },
    {
      id: 'acceptable-use',
      title: '4. Acceptable Use',
      body: ['You agree not to misuse QueryCraft or interfere with the security, availability, or integrity of the Service.'],
      bullets: [
        "Do not access another person's device, browser profile, or workspace data without permission.",
        'Do not overload, exploit, probe, or disrupt QueryCraft systems, APIs, databases, or networks.',
        'Do not upload malicious files, scripts, payloads, or unauthorized content.',
        'Do not circumvent classroom rules or restrictions set by your institution.',
        'Do not use automated scraping, bots, or scripts unless expressly authorized.',
      ],
    },
    {
      id: 'academic-integrity',
      title: '5. Educational Use and Academic Integrity',
      body: [
        'QueryCraft is intended to support learning and assessment. If you use QueryCraft in a class, lab, test, or institutional setting, you are responsible for following the academic integrity rules that apply to that setting.',
      ],
    },
    {
      id: 'privacy',
      title: '6. Data and Privacy',
      body: [
        'Your use of QueryCraft is also governed by the Privacy Policy, which explains how information is collected, stored, used, and protected.',
      ],
    },
    {
      id: 'security',
      title: '7. Security Measures',
      body: [
        'QueryCraft uses a local-first architecture for most learning features, with workspace data kept in your browser storage. The Service does not require sign-in. Server-side API routes are limited to seed dataset loading and optional AI-assisted normalization analysis.',
      ],
    },
    {
      id: 'third-party-services',
      title: '8. Third-Party Services',
      body: [
        'QueryCraft may use third-party services or libraries to provide parts of the Service. Optional AI-assisted normalization analysis may send sanitized schema, dependency, and sample table data to an AI provider when enabled and used. Third-party services are governed by their own terms and privacy policies.',
      ],
    },
    {
      id: 'user-content',
      title: '9. User Content',
      body: [
        'You retain responsibility for content you create, import, enter, or submit in QueryCraft, including SQL statements, schemas, diagrams, generated tables, and sample data.',
      ],
    },
    {
      id: 'intellectual-property',
      title: '10. Intellectual Property',
      body: [
        'QueryCraft and its original content, interface, features, and functionality are protected by applicable intellectual property laws. You may not copy, modify, distribute, or create derivative works from the Service except as permitted by the applicable project license, written permission, or law.',
      ],
    },
    {
      id: 'availability',
      title: '11. Service Availability',
      body: [
        'QueryCraft is provided on an as available basis. We do not guarantee uninterrupted access, error-free operation, data availability, or compatibility with every browser, device, or deployment environment.',
      ],
    },
    {
      id: 'liability',
      title: '12. Limitation of Liability',
      body: [
        'To the fullest extent permitted by law, QueryCraft and its maintainers, operators, contributors, administrators, or affiliated organizations will not be liable for indirect, incidental, special, consequential, exemplary, or punitive damages arising from your use of or inability to use the Service.',
      ],
    },
    {
      id: 'access-restrictions',
      title: '13. Access Restrictions',
      body: [
        'We or the operator of a deployment may restrict access to QueryCraft if we believe a user has misused the Service, compromised security, violated applicable rules, or created risk for other users or systems.',
      ],
    },
    {
      id: 'changes',
      title: '14. Changes to These Terms',
      body: [
        'We may update these Terms from time to time. Updated terms will be posted with a revised last updated date. Continued use of QueryCraft after changes are posted means you accept the updated Terms.',
      ],
    },
  ],
};
