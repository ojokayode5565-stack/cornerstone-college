-- ============================================================================
-- 004_realtime_and_seed.sql
-- Enable Supabase Realtime publications and seed initial published content
-- ============================================================================

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'announcements',
    'news',
    'events',
    'gallery',
    'videos',
    'pages',
    'settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- Seed default school website settings
-- ----------------------------------------------------------------------------
INSERT INTO public.settings (setting_key, setting_value, description, is_public)
VALUES (
  'school_info',
  '{
    "school_name": "Cornerstone Group of Schools",
    "short_name": "Cornerstone College",
    "motto": "Discipline and Excellence",
    "established_year": "2008",
    "address": "New Iyaji Layout, Oyo, Oyo State, Nigeria",
    "phone_primary": "+234 806 030 7628",
    "phone_secondary": "+234 803 000 0000",
    "whatsapp_number": "2348060307628",
    "email_info": "info@cornerstonecollege.com",
    "email_admissions": "admissions@cornerstonecollege.com",
    "academic_session": "2026/2027",
    "admissions_open": true,
    "admissions_badge": "2026/2027 Admissions Open",
    "facebook_url": "https://facebook.com",
    "instagram_url": "https://instagram.com",
    "linkedin_url": "https://linkedin.com"
  }'::jsonb,
  'Global school identity, contact details, and admissions status',
  true
)
ON CONFLICT (setting_key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Seed default videos
-- ----------------------------------------------------------------------------
INSERT INTO public.videos (title, description, video_type, video_url, sort_order, status, published_at)
VALUES
  (
    'Robotics & STEM Showcase',
    'Watch our senior students present robotics projects and coding challenges.',
    'youtube',
    'https://www.youtube.com/embed/1DymrR07VKo',
    1,
    'published',
    timezone('utc', now())
  ),
  (
    'Boarding Life at Cornerstone',
    'A look at the daily structured routines, study hours, and fellowship of our boarders.',
    'youtube',
    'https://www.youtube.com/embed/Y6Kuc_Hn1c8',
    2,
    'published',
    timezone('utc', now())
  );

-- ----------------------------------------------------------------------------
-- Seed default gallery items
-- ----------------------------------------------------------------------------
INSERT INTO public.gallery (title, description, category, image_url, sort_order, status, published_at)
VALUES
  ('Python Workshop', 'Students building foundational programming projects.', 'stem', 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=800&h=600&fit=crop', 1, 'published', timezone('utc', now())),
  ('Robotics Lab', 'Hands-on robotics experimentation and teamwork.', 'stem', 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?w=800&h=600&fit=crop', 2, 'published', timezone('utc', now())),
  ('Electronics Projects', 'Circuit design and hardware engineering sessions.', 'stem', 'https://images.unsplash.com/photo-1581092160562-40aa08e78837?w=800&h=600&fit=crop', 3, 'published', timezone('utc', now())),
  ('Debate Competition', 'Literary and debating society inter-school showcase.', 'clubs', 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=800&h=600&fit=crop', 1, 'published', timezone('utc', now())),
  ('Music Orchestra', 'School choir and instrumental ensemble practice.', 'clubs', 'https://images.unsplash.com/photo-1598300042247-d088f8ab3a91?w=800&h=600&fit=crop', 2, 'published', timezone('utc', now())),
  ('Press Club Meeting', 'Student journalists preparing the termly newsletter.', 'clubs', 'https://images.unsplash.com/photo-1503428593586-e225b39bddfe?w=800&h=600&fit=crop', 3, 'published', timezone('utc', now())),
  ('Inter-house Athletics', 'Annual track and field sports festival.', 'sports', 'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=800&h=600&fit=crop', 1, 'published', timezone('utc', now())),
  ('Football Training', 'Afternoon football drills on the school pitch.', 'sports', 'https://images.unsplash.com/photo-1579952363873-27f3bade9f55?w=800&h=600&fit=crop', 2, 'published', timezone('utc', now())),
  ('Basketball Court', 'Students practising teamwork and court skills.', 'sports', 'https://images.unsplash.com/photo-1546519638-68e109498ffc?w=800&h=600&fit=crop', 3, 'published', timezone('utc', now())),
  ('Painting Workshop', 'Creative studio painting and colour exploration.', 'arts', 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&h=600&fit=crop', 1, 'published', timezone('utc', now())),
  ('Drama Performance', 'Students performing on stage during Cultural Day.', 'arts', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=800&h=600&fit=crop', 2, 'published', timezone('utc', now())),
  ('Cultural Display', 'Celebrating rich heritage through traditional arts.', 'arts', 'https://images.unsplash.com/photo-1519671282429-b44660ead0a7?w=800&h=600&fit=crop', 3, 'published', timezone('utc', now()));

-- ----------------------------------------------------------------------------
-- Seed editable school page content (Home, Academics, Achievements, About, Admissions)
-- ----------------------------------------------------------------------------
INSERT INTO public.pages (slug, page_group, title, subtitle, content, metadata, image_url, status, published_at)
VALUES
  (
    'home-welcome',
    'home',
    'Building Pillars of Truth and Character',
    'Welcome to Cornerstone Group of Schools',
    'For nearly two decades, Christ the Cornerstone Model College has maintained a standard of excellence, providing an education that goes beyond certificates to build character, resilience, and creative thinkers. We welcome your family to discover an environment where students do not just study—they find their unique paths to making a global impact.',
    '{"quote": "Education without character is like a ship without a rudder. We raise our children to be anchored, skilled, and victorious.", "leader_name": "Mrs. B.O Ojo", "leader_role": "Proprietress"}'::jsonb,
    'assets/img/director.jpg',
    'published',
    timezone('utc', now())
  ),
  (
    'home-achievements',
    'achievements',
    'Our Records Speak',
    'Why Choose Cornerstone Group of Schools',
    'Over the years, we have raised award-winning pupils, students, and alumni who continue to impact universities in Nigeria and abroad.',
    '{"metrics": [{"value": "100%", "label": "WAEC & JAMB Success"}, {"value": "1380+", "label": "Average SAT Score"}, {"value": "500+", "label": "Successful Alumni"}, {"value": "98%", "label": "Parent Satisfaction"}], "cards": [{"stat": "18+", "title": "Years of History", "desc": "A proven track record of nurturing school children to become strong, confident, and God-fearing individuals."}, {"stat": "1,200+", "title": "Total Enrollments", "desc": "Generations of families in Oyo have chosen Cornerstone, with siblings following in their family footsteps."}, {"stat": "100%", "title": "UTME & WAEC Pass Rate", "desc": "Our students consistently secure admission at prestigious tertiary institutions to pursue professional degrees."}, {"stat": "98%", "title": "Alumni Success", "desc": "Graduates from Cornerstone enter the workforce as highly disciplined and skilled leaders in their respective fields."}]}'::jsonb,
    NULL::text,
    'published',
    timezone('utc', now())
  ),
  (
    'academics-preschool',
    'academics',
    'Preschool & Nursery (Ages 18 Months - 5 Years)',
    'Early Years',
    'Our early childhood programme focuses on cognitive, sensory, and spiritual foundations. In a warm, loving, and highly supervised environment, children take their first steps in numeracy, literacy, and community interaction through play-based activities and bible stories.',
    '{"highlights": ["Early Reading and Phonics (letter sounds & word formations)", "Sensory coordination and creative hand-eye activities", "Basic Numbers, counting, and simple mathematical reasoning", "Character foundation and introduction to Christian values"]}'::jsonb,
    'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=600&h=450&fit=crop',
    'published',
    timezone('utc', now())
  ),
  (
    'academics-primary',
    'academics',
    'Primary School (Basic 1 - 6)',
    'Foundational Years',
    'Our primary curriculum blends academic rigor with initial critical thinking skills. Under the guidance of skilled educators, pupils build confidence, learn primary sciences, study humanities, and acquire initial digital computing skills.',
    '{"highlights": ["Core Mathematics, Quantitative reasoning, and Word Problems", "English Grammar, Reading Comprehension, and Creative Writing", "Basic Science, Technology, and Agricultural Studies", "Social Studies, Civic Education, and Bible Knowledge studies", "Introduction to Desktop Computing operations"]}'::jsonb,
    'https://images.unsplash.com/photo-1577896851231-70ef18881754?w=600&h=450&fit=crop',
    'published',
    timezone('utc', now())
  ),
  (
    'academics-secondary',
    'academics',
    'Secondary School (JSS 1 - SSS 3)',
    'High School Years',
    'Our secondary department provides a comprehensive education preparing students for national and international examinations. Blending a rigorous academic syllabus with STEM computing and boarding house discipline, we raise exam-ready scholars and mature young adults.',
    '{"highlights": ["Junior Secondary: Mathematics, English, Integrated Science, Business Studies, Yoruba Language, French, Computer Studies.", "Senior Science: Physics, Chemistry, Biology, Mathematics, Further Mathematics, Geography, Agricultural Science.", "Senior Arts & Commercial: Government, Literature in English, Financial Accounting, Commerce, Christian Religious Studies.", "Rigorous test drills for WAEC, NECO, and UTME (JAMB)"]}'::jsonb,
    'assets/img/hero2.jpg',
    'published',
    timezone('utc', now())
  ),
  (
    'about-story',
    'about',
    'Almost 20 Years of Providing Quality Education',
    'Our Story',
    'Founded in 2008, Cornerstone Group of Schools was established with a singular mission: to provide a balanced primary and secondary educational program that integrates rigorous academic training with deep moral values. Located in the tranquil, serene environs of New Iyaji Layout in Oyo State, Nigeria, our school has expanded from a small block of classrooms to a sprawling co-educational campus offering both day-school and high-standard boarding options.',
    '{}'::jsonb,
    'assets/img/hero1.jpg',
    'published',
    timezone('utc', now())
  ),
  (
    'about-mission',
    'about',
    'Our Vision & Mission',
    'Mission & Vision',
    'We are dedicated to providing a comprehensive, technology-driven education built on solid biblical values. Guided by qualified, caring educators, we create a secure and conducive environment that stimulates critical thinking, practical research, and ethical responsibility in every child.',
    '{"vision": "To be a premier Christian model institution of learning that raises highly disciplined, creative, and competent leaders who excel academically, morally, and spiritually, making a lasting impact in a globalized society."}'::jsonb,
    NULL::text,
    'published',
    timezone('utc', now())
  ),
  (
    'admissions-info',
    'admissions',
    '2026/2027 Admissions & Fee Guidelines',
    'Enrollment',
    'Our fees are structured to guarantee high-quality child training that families can sustain. Textbook fees, uniform costs, and registration fees are charged separately. Please consult the bursar office for the complete, up-to-date fees invoice.',
    '{"fee_note": "Textbook fees, uniform costs, and registration fees are charged separately. Please consult the bursar office for the complete, up-to-date fees invoice."}'::jsonb,
    NULL::text,
    'published',
    timezone('utc', now())
  )
ON CONFLICT (slug) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Seed initial published Announcements, News, and Upcoming Events
-- ----------------------------------------------------------------------------
INSERT INTO public.announcements (title, content, category, priority, is_pinned, status, published_at)
VALUES
  (
    '2026/2027 Admissions Now Open Across All Levels',
    'Application forms for Preschool, Primary, and Junior/Senior Secondary (Day & Boarding) are now available at the school administrative office and online via our admissions page.',
    'admissions',
    'important',
    true,
    'published',
    timezone('utc', now())
  ),
  (
    'Resumption & Orientation Schedule for New Term',
    'Boarding students are expected to resume on Sunday ahead of Monday morning assembly. Parents should ensure all clearance slips are presented at the gate.',
    'academic',
    'normal',
    false,
    'published',
    timezone('utc', now()) - interval '2 days'
  );

INSERT INTO public.news (title, slug, summary, content, category, image_url, is_featured, status, published_at)
VALUES
  (
    'Cornerstone Students Excel in 2026 Oyo State STEM & Robotics Challenge',
    'cornerstone-students-excel-stem-robotics-2026',
    'Our Senior Secondary STEM team earned top honours for their automated solar irrigation prototype at the regional science exhibition.',
    'Students from Christ the Cornerstone Model College showcased remarkable engineering ingenuity at the 2026 Oyo State STEM & Robotics Challenge. Guided by the Digital Lab instructors, the team built a microcontroller-based solar irrigation monitor designed for local farms.',
    'achievements',
    'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?w=800&h=600&fit=crop',
    true,
    'published',
    timezone('utc', now()) - interval '1 day'
  ),
  (
    '100% Distinction & Credit Pass Rate Maintained in National Examinations',
    '100-percent-waec-neco-pass-rate-2026',
    'Consistent academic mentoring, well-equipped science laboratories, and structured boarding prep continue to yield stellar WAEC & UTME outcomes.',
    'Christ the Cornerstone Model College celebrates another outstanding academic milestone as our graduating cohort achieved a 100% pass rate across core Mathematics, English, and Science subjects.',
    'academics',
    'https://images.unsplash.com/photo-1577896851231-70ef18881754?w=800&h=600&fit=crop',
    false,
    'published',
    timezone('utc', now()) - interval '5 days'
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.events (title, description, event_date, location, category, image_url, status, published_at)
VALUES
  (
    'Entrance Examination & Parent Interactive Session',
    'Prospective candidates for Primary and Secondary classes will sit for Mathematics, English, and General Reasoning assessments followed by parent interviews.',
    timezone('utc', now()) + interval '14 days',
    'Main Examination Hall, New Iyaji Layout, Oyo',
    'admissions',
    'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=800&h=600&fit=crop',
    'published',
    timezone('utc', now())
  ),
  (
    'Annual Inter-House Sports & Cultural Festival',
    'A full day of track events, football finals, march-past parades, and traditional cultural showcases celebrating student teamwork and heritage.',
    timezone('utc', now()) + interval '30 days',
    'Cornerstone Sports Arena, Oyo',
    'sports',
    'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?w=800&h=600&fit=crop',
    'published',
    timezone('utc', now())
  );
