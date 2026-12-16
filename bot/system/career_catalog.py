from __future__ import annotations

import json
import re
from pathlib import Path

CATALOG_VERSION = 1
CUSTOM_ID = 'custom'
SCOPES = ('', 'medical', 'financial', 'legal', 'safety', 'aviation')
_ID = re.compile(r'^[a-z][a-z0-9_]{1,40}$')

INDUSTRIES = (
    {
        'id': 'business', 'name': 'Business & Management', 'icon': '💼', 'scope': '',
        'specs': (
            ('business_english', 'Business English', ('Business English Specialist', 'Executive Assistant', 'Office Manager')),
            ('business_admin', 'Business Administration', ('Business Administrator', 'Operations Coordinator', 'Administrative Manager')),
            ('management', 'Management', ('Team Leader', 'Department Manager', 'General Manager')),
            ('exec_communication', 'Executive Communication', ('Executive', 'Chief of Staff', 'Director')),
            ('international_business', 'International Business', ('International Business Manager', 'Export Manager', 'Regional Manager')),
            ('entrepreneurship', 'Entrepreneurship', ('Founder', 'Startup Operator', 'Small Business Owner')),
            ('business_development', 'Business Development', ('Business Development Manager', 'Partnerships Manager', 'Strategy Analyst')),
        ),
        'scenarios': ('Leading a team meeting', 'Presenting a proposal to management', 'Negotiating terms with a client', 'Discussing business strategy',
                      'Resolving a workplace conflict', 'Managing an international partnership', 'Giving and receiving performance feedback',
                      'Reporting quarterly results', 'Handling a delayed delivery with a key customer'),
        'documents': ('business email', 'meeting minutes', 'project proposal', 'executive summary', 'quarterly report', 'partnership agreement summary'),
        'pairs': (('Manager', 'Employee'), ('Salesperson', 'Client'), ('Business Partner', 'Investor'), ('Director', 'Department Head'), ('Account Manager', 'Overseas Buyer')),
    },
    {
        'id': 'it', 'name': 'Information Technology & Software', 'icon': '💻', 'scope': '',
        'specs': (
            ('software_dev', 'Software Development', ('Software Developer', 'Frontend Developer', 'Backend Developer', 'Full-stack Developer')),
            ('quality', 'Quality & Testing', ('QA Engineer', 'Test Automation Engineer')),
            ('devops', 'DevOps & Infrastructure', ('DevOps Engineer', 'Site Reliability Engineer', 'Cloud Engineer')),
            ('cybersecurity', 'Cybersecurity', ('Cybersecurity Analyst', 'Security Engineer')),
            ('it_support', 'IT Support', ('IT Support Specialist', 'Systems Administrator', 'Help Desk Technician')),
            ('data', 'Data Analysis', ('Data Analyst', 'Business Intelligence Analyst')),
            ('ai_ml', 'AI & Machine Learning', ('Machine Learning Engineer', 'AI Engineer', 'Data Scientist')),
            ('product', 'Product Management', ('Product Manager', 'Product Owner')),
        ),
        'scenarios': ('Joining a daily stand-up', 'Explaining a software bug', 'Discussing API requirements', 'Reviewing technical specifications',
                      'Handling a production incident', 'Participating in code review', 'Explaining a deployment delay',
                      'Discussing cybersecurity concerns', 'Presenting a software product to a client', 'Writing technical documentation'),
        'documents': ('incident report', 'technical documentation', 'pull request description', 'customer support ticket', 'release notes', 'product specification'),
        'pairs': (('Developer', 'Project Manager'), ('Developer', 'QA Engineer'), ('Technical Support Agent', 'Customer'), ('Developer', 'Client'), ('Security Analyst', 'Engineering Lead')),
    },
    {
        'id': 'healthcare', 'name': 'Healthcare & Medicine', 'icon': '🩺', 'scope': 'medical',
        'specs': (
            ('clinical_medicine', 'Medicine', ('Doctor', 'Medical Assistant')),
            ('nursing', 'Nursing', ('Nurse', 'Nursing Assistant')),
            ('pharmacy', 'Pharmacy', ('Pharmacist', 'Pharmacy Technician')),
            ('dentistry', 'Dentistry', ('Dentist', 'Dental Assistant')),
            ('hospital_admin', 'Hospital Administration', ('Hospital Administrator', 'Patient Registration Officer', 'Medical Receptionist')),
            ('healthcare_management', 'Healthcare Management', ('Healthcare Manager', 'Clinic Manager')),
            ('medical_research', 'Medical Research', ('Clinical Research Coordinator', 'Medical Researcher')),
        ),
        'scenarios': ('Patient registration at the front desk', 'Communicating with patients about appointments', 'A shift handover between colleagues',
                      'Scheduling and rescheduling appointments', 'Explaining a routine procedure in plain language',
                      'Discussing medical terminology with colleagues', 'Hospital administration and billing enquiries', 'Coordinating with a pharmacy about an order'),
        'documents': ('appointment letter', 'handover note', 'patient information leaflet for a routine procedure', 'internal hospital memo', 'clinic policy notice', 'research study summary'),
        'pairs': (('Nurse', 'Doctor'), ('Receptionist', 'Patient'), ('Pharmacist', 'Customer'), ('Hospital Administrator', 'Department Head'), ('Medical Assistant', 'Patient')),
    },
    {
        'id': 'finance', 'name': 'Finance, Accounting & Banking', 'icon': '📊', 'scope': 'financial',
        'specs': (
            ('accounting', 'Accounting', ('Accountant', 'Accounts Payable Clerk', 'Bookkeeper')),
            ('financial_analysis', 'Financial Analysis', ('Financial Analyst', 'FP&A Analyst')),
            ('audit', 'Audit', ('Auditor', 'Internal Auditor')),
            ('banking', 'Banking', ('Bank Teller', 'Relationship Manager', 'Credit Officer')),
            ('investment', 'Investment', ('Investment Analyst', 'Portfolio Assistant')),
            ('insurance', 'Insurance', ('Insurance Agent', 'Claims Handler', 'Underwriting Assistant')),
            ('corporate_finance', 'Corporate Finance', ('Corporate Finance Manager', 'Treasury Analyst')),
            ('financial_management', 'Financial Management', ('Finance Manager', 'Chief Financial Officer')),
        ),
        'scenarios': ('Discussing financial statements', 'Explaining budget variances', 'Preparing for an audit', 'Discussing cash flow',
                      'Presenting financial performance', 'Explaining accounting discrepancies', 'Handling a customer enquiry at a bank',
                      'Closing the month-end books with colleagues'),
        'documents': ('financial report commentary', 'audit query email', 'budget variance memo', 'invoice dispute email', 'management accounts summary', 'bank service notice'),
        'pairs': (('Accountant', 'Finance Manager'), ('Auditor', 'Department Head'), ('Banker', 'Customer'), ('Financial Analyst', 'Director'), ('Insurance Agent', 'Client')),
    },
    {
        'id': 'engineering', 'name': 'Engineering & Manufacturing', 'icon': '⚙️', 'scope': 'safety',
        'specs': (
            ('mechanical', 'Mechanical Engineering', ('Mechanical Engineer', 'Design Engineer')),
            ('electrical', 'Electrical Engineering', ('Electrical Engineer', 'Electronics Engineer')),
            ('civil_eng', 'Civil Engineering', ('Civil Engineer', 'Infrastructure Engineer')),
            ('industrial', 'Industrial Engineering', ('Industrial Engineer', 'Process Engineer')),
            ('manufacturing', 'Manufacturing', ('Production Supervisor', 'Plant Manager', 'Production Planner')),
            ('quality_control', 'Quality Control', ('Quality Control Inspector', 'Quality Engineer')),
            ('automation', 'Automation', ('Automation Engineer', 'PLC Programmer')),
            ('maintenance', 'Maintenance Engineering', ('Maintenance Engineer', 'Maintenance Technician')),
        ),
        'scenarios': ('Discussing technical specifications', 'Reporting quality issues on the line', 'Conducting a maintenance discussion',
                      'Explaining production delays', 'Discussing project requirements with a client', 'Communicating inspection results',
                      'Presenting a root-cause analysis', 'Handing over a shift on the production floor'),
        'documents': ('inspection report', 'maintenance work order', 'technical specification summary', 'non-conformance report', 'production status email', 'supplier query'),
        'pairs': (('Engineer', 'Supervisor'), ('Quality Inspector', 'Production Manager'), ('Maintenance Technician', 'Plant Manager'), ('Engineer', 'Client'), ('Supplier', 'Procurement Officer')),
    },
    {
        'id': 'marketing', 'name': 'Marketing & Sales', 'icon': '📣', 'scope': '',
        'specs': (
            ('digital_marketing', 'Digital Marketing', ('Digital Marketing Specialist', 'Social Media Manager', 'Performance Marketer')),
            ('content_marketing', 'Content Marketing', ('Content Marketer', 'Copywriter')),
            ('seo', 'SEO', ('SEO Specialist', 'Search Analyst')),
            ('advertising', 'Advertising', ('Advertising Executive', 'Media Planner')),
            ('brand', 'Brand Management', ('Brand Manager', 'Marketing Manager')),
            ('sales', 'Sales', ('Sales Executive', 'Sales Manager')),
            ('biz_dev_sales', 'Business Development', ('Business Development Representative', 'Account Executive')),
            ('intl_sales', 'International Sales', ('International Sales Manager', 'Export Sales Representative')),
        ),
        'scenarios': ('Presenting a campaign plan', 'Discussing campaign results and metrics', 'Pitching to a new client', 'Handling a pricing objection',
                      'Negotiating a delivery schedule', 'Briefing an agency', 'Following up after a trade fair', 'Reporting monthly sales performance'),
        'documents': ('campaign brief', 'sales follow-up email', 'product description', 'performance report', 'press release', 'quotation email'),
        'pairs': (('Sales Manager', 'International Client'), ('Marketing Manager', 'Agency Account Director'), ('Salesperson', 'Prospect'), ('SEO Specialist', 'Content Manager'), ('Brand Manager', 'Designer')),
    },
    {
        'id': 'customer_service', 'name': 'Customer Service', 'icon': '🎧', 'scope': '',
        'specs': (
            ('support', 'Customer Support', ('Customer Support Agent', 'Customer Care Representative')),
            ('call_center', 'Call Center', ('Call Center Agent', 'Team Supervisor')),
            ('tech_support', 'Technical Support', ('Technical Support Agent', 'Support Engineer')),
            ('customer_success', 'Customer Success', ('Customer Success Manager', 'Onboarding Specialist')),
            ('complaints', 'Complaint Handling', ('Complaint Handler', 'Escalation Specialist')),
            ('account_mgmt', 'Account Management', ('Account Manager', 'Key Account Manager')),
        ),
        'scenarios': ('Greeting a customer and identifying the issue', 'Handling an angry customer', 'Troubleshooting step by step over the phone',
                      'Escalating a case to a specialist', 'Following up on an unresolved ticket', 'Apologising for a service failure',
                      'Explaining a refund or replacement policy', 'Onboarding a new customer'),
        'documents': ('support ticket', 'customer complaint email', 'service apology email', 'knowledge base article', 'escalation note', 'satisfaction survey summary'),
        'pairs': (('Support Agent', 'Customer'), ('Agent', 'Team Supervisor'), ('Customer Success Manager', 'Client'), ('Technical Support Agent', 'Customer'), ('Account Manager', 'Key Customer')),
    },
    {
        'id': 'hospitality', 'name': 'Hospitality & Tourism', 'icon': '🏨', 'scope': '',
        'specs': (
            ('hotel_mgmt', 'Hotel Management', ('Hotel Manager', 'Guest Relations Manager')),
            ('front_desk', 'Front Desk', ('Front Desk Agent', 'Concierge')),
            ('restaurant_mgmt', 'Restaurant Management', ('Restaurant Manager', 'Head Waiter')),
            ('fnb', 'Food & Beverage Service', ('Waiter', 'Bartender', 'Barista')),
            ('tourism', 'Tourism', ('Tour Guide', 'Tourism Officer')),
            ('travel_ops', 'Travel Operations', ('Travel Consultant', 'Tour Operator')),
            ('airline_cs', 'Airline Customer Service', ('Check-in Agent', 'Cabin Crew')),
        ),
        'scenarios': ('Checking a guest in and out', 'Handling a room complaint', 'Taking a restaurant reservation and special requests',
                      'Guiding a tour group', 'Changing a travel booking', 'Dealing with a delayed flight at the airline desk',
                      'Upselling a hotel package politely', 'Briefing the team before service'),
        'documents': ('booking confirmation email', 'guest complaint reply', 'tour itinerary', 'menu description', 'hotel policy notice', 'travel advisory notice'),
        'pairs': (('Front Desk Agent', 'Guest'), ('Waiter', 'Customer'), ('Tour Guide', 'Tourist'), ('Hotel Manager', 'Unhappy Guest'), ('Travel Consultant', 'Client')),
    },
    {
        'id': 'logistics', 'name': 'Logistics & Supply Chain', 'icon': '🚚', 'scope': '',
        'specs': (
            ('logistics_ops', 'Logistics', ('Logistics Coordinator', 'Dispatcher')),
            ('import_export', 'Import & Export', ('Import Export Executive', 'Customs Documentation Officer')),
            ('procurement', 'Procurement', ('Procurement Officer', 'Buyer')),
            ('warehouse', 'Warehouse Management', ('Warehouse Manager', 'Inventory Controller')),
            ('scm', 'Supply Chain Management', ('Supply Chain Planner', 'Supply Chain Manager')),
            ('freight', 'Freight Forwarding', ('Freight Forwarder', 'Shipping Coordinator')),
            ('shipping', 'Shipping', ('Shipping Agent', 'Port Operations Coordinator')),
        ),
        'scenarios': ('Tracking a delayed shipment with a carrier', 'Negotiating freight rates', 'Clarifying shipping documents with a customs broker',
                      'Handling a stock discrepancy in the warehouse', 'Placing and confirming a purchase order', 'Explaining a supply delay to a customer',
                      'Coordinating a container pick-up', 'Reporting on delivery performance'),
        'documents': ('shipping notice', 'purchase order email', 'delivery delay notification', 'warehouse inventory report', 'carrier quotation', 'supplier performance summary'),
        'pairs': (('Logistics Coordinator', 'Carrier Representative'), ('Buyer', 'Supplier'), ('Warehouse Manager', 'Inventory Controller'), ('Freight Forwarder', 'Exporter'), ('Planner', 'Operations Director')),
    },
    {
        'id': 'hr', 'name': 'Human Resources', 'icon': '🧑‍💼', 'scope': '',
        'specs': (
            ('recruitment', 'Recruitment', ('Recruiter', 'Recruitment Coordinator')),
            ('talent_acquisition', 'Talent Acquisition', ('Talent Acquisition Specialist', 'Sourcing Specialist')),
            ('hr_management', 'HR Management', ('HR Manager', 'HR Business Partner', 'HR Generalist')),
            ('employee_relations', 'Employee Relations', ('Employee Relations Specialist', 'HR Advisor')),
            ('training_dev', 'Training & Development', ('Learning and Development Specialist', 'Training Coordinator')),
            ('performance', 'Performance Management', ('Performance Manager', 'Compensation and Benefits Analyst')),
        ),
        'scenarios': ('Conducting a job interview', 'Making and negotiating a job offer', 'Onboarding a new employee', 'Giving feedback in a performance review',
                      'Handling an employee concern', 'Explaining company policy changes', 'Coordinating a training programme', 'Running an exit interview'),
        'documents': ('job advertisement', 'offer letter email', 'interview feedback summary', 'company policy announcement', 'performance review summary', 'onboarding checklist email'),
        'pairs': (('Recruiter', 'Candidate'), ('HR Manager', 'Employee'), ('Hiring Manager', 'Recruiter'), ('Trainer', 'Trainee'), ('HR Advisor', 'Team Leader')),
    },
    {
        'id': 'project_mgmt', 'name': 'Project Management', 'icon': '🗂️', 'scope': '',
        'specs': (
            ('pm', 'Project Management', ('Project Manager', 'Project Coordinator')),
            ('agile', 'Agile Project Management', ('Agile Project Manager', 'Delivery Manager')),
            ('scrum', 'Scrum', ('Scrum Master', 'Product Owner')),
            ('program', 'Program Management', ('Program Manager', 'PMO Analyst')),
            ('business_analysis', 'Business Analysis', ('Business Analyst', 'Systems Analyst')),
            ('stakeholder', 'Stakeholder Management', ('Stakeholder Manager', 'Change Manager')),
        ),
        'scenarios': ('Running a kick-off meeting', 'Reporting project status', 'Negotiating scope and deadlines', 'Managing a risk or issue',
                      'Facilitating a sprint retrospective', 'Gathering requirements from stakeholders', 'Escalating a blocker to a sponsor', 'Closing a project and capturing lessons learned'),
        'documents': ('status report', 'risk register summary', 'meeting minutes with action items', 'change request', 'requirements summary', 'project closure report'),
        'pairs': (('Project Manager', 'Team Member'), ('Project Manager', 'Sponsor'), ('Business Analyst', 'Stakeholder'), ('Scrum Master', 'Developer'), ('Program Manager', 'Project Manager')),
    },
    {
        'id': 'legal', 'name': 'Law & Legal Services', 'icon': '⚖️', 'scope': 'legal',
        'specs': (
            ('legal_assist', 'Legal Assistance', ('Legal Assistant', 'Paralegal')),
            ('law_practice', 'Legal Practice', ('Lawyer', 'Associate Solicitor')),
            ('corporate_legal', 'Corporate Legal', ('In-house Counsel', 'Corporate Legal Officer')),
            ('contracts', 'Contract Management', ('Contract Manager', 'Contract Administrator')),
            ('compliance', 'Compliance', ('Compliance Officer', 'Compliance Analyst')),
            ('legal_admin', 'Legal Administration', ('Legal Administrator', 'Legal Secretary')),
        ),
        'scenarios': ('Explaining the scope of a contract to a client', 'Clarifying terms with the other party', 'Briefing a colleague on a matter',
                      'Scheduling a meeting or hearing', 'Reviewing a compliance requirement with a manager', 'Requesting missing documents from a client',
                      'Summarising a contract clause in plain language', 'Following up on a pending signature'),
        'documents': ('client update email', 'contract clause summary', 'internal legal memo outline', 'compliance notice', 'document request letter', 'meeting note'),
        'pairs': (('Lawyer', 'Client'), ('Paralegal', 'Lawyer'), ('Compliance Officer', 'Department Manager'), ('Contract Manager', 'Supplier Representative'), ('Legal Assistant', 'Court Clerk')),
    },
    {
        'id': 'construction', 'name': 'Construction & Architecture', 'icon': '🏗️', 'scope': 'safety',
        'specs': (
            ('construction_mgmt', 'Construction Management', ('Construction Manager', 'Project Engineer')),
            ('architecture', 'Architecture', ('Architect', 'Architectural Designer')),
            ('site_eng', 'Site Engineering', ('Site Engineer', 'Site Supervisor')),
            ('structural', 'Structural Engineering', ('Structural Engineer', 'Structural Designer')),
            ('qs', 'Quantity Surveying', ('Quantity Surveyor', 'Cost Estimator')),
            ('site_safety_comm', 'Construction Safety Communication', ('Site Safety Officer', 'Health and Safety Coordinator')),
        ),
        'scenarios': ('Running a site coordination meeting', 'Explaining a design change to a contractor', 'Reporting progress and delays on site',
                      'Discussing a drawing clarification', 'Delivering a toolbox talk on site safety communication', 'Negotiating a variation order',
                      'Presenting a design concept to a client', 'Reviewing a bill of quantities'),
        'documents': ('site progress report', 'request for information', 'variation order email', 'toolbox talk notice', 'design brief summary', 'inspection checklist note'),
        'pairs': (('Site Engineer', 'Contractor'), ('Architect', 'Client'), ('Quantity Surveyor', 'Project Manager'), ('Safety Officer', 'Site Workers'), ('Structural Engineer', 'Architect')),
    },
    {
        'id': 'education', 'name': 'Education & Training', 'icon': '🎓', 'scope': '',
        'specs': (
            ('english_teacher', 'English Teaching', ('English Teacher', 'IELTS Instructor')),
            ('lecturer', 'University Teaching', ('University Lecturer', 'Teaching Assistant')),
            ('academic_research', 'Academic Research', ('Academic Researcher', 'Research Assistant')),
            ('edu_management', 'Educational Management', ('School Administrator', 'Head of Department', 'Academic Coordinator')),
            ('corporate_training', 'Corporate Training', ('Corporate Trainer', 'Learning Facilitator')),
        ),
        'scenarios': ('Planning and introducing a lesson', 'Giving feedback on student work', 'Presenting at an academic conference',
                      'Meeting a parent or student about progress', 'Facilitating a corporate workshop', 'Writing a grant or research proposal summary',
                      'Handling classroom or session disruption', 'Coordinating a curriculum update with colleagues'),
        'documents': ('lesson plan summary', 'student feedback note', 'conference abstract', 'course syllabus summary', 'training needs email', 'research proposal summary'),
        'pairs': (('Teacher', 'Student'), ('Lecturer', 'Research Student'), ('Trainer', 'Participant'), ('Head of Department', 'Teacher'), ('Academic Coordinator', 'Parent')),
    },
    {
        'id': 'aviation_auto', 'name': 'Aviation & Automotive', 'icon': '✈️', 'scope': 'aviation',
        'specs': (
            ('aviation', 'Aviation', ('Flight Operations Officer', 'Cabin Crew', 'Dispatcher')),
            ('airport_ops', 'Airport Operations', ('Airport Operations Officer', 'Ground Handling Agent', 'Passenger Services Agent')),
            ('aircraft_maint_comm', 'Aircraft Maintenance Communication', ('Aircraft Maintenance Technician', 'Maintenance Controller')),
            ('automotive_eng', 'Automotive Engineering', ('Automotive Engineer', 'Test Engineer')),
            ('automotive_sales', 'Automotive Sales', ('Car Sales Consultant', 'Dealership Sales Manager')),
            ('vehicle_service', 'Vehicle Service', ('Service Advisor', 'Automotive Technician')),
        ),
        'scenarios': ('Coordinating a ground handling turnaround', 'Explaining a flight delay to passengers', 'Handing over a maintenance shift',
                      'Reporting a defect to a maintenance controller', 'Explaining vehicle options to a customer', 'Booking and explaining a vehicle service',
                      'Discussing a test result with an engineering team', 'Briefing a team before an operation'),
        'documents': ('shift handover note', 'passenger information notice', 'service quotation email', 'defect report summary', 'dealership offer email', 'test report summary'),
        'pairs': (('Ground Agent', 'Passenger'), ('Maintenance Technician', 'Maintenance Controller'), ('Sales Consultant', 'Customer'), ('Service Advisor', 'Customer'), ('Operations Officer', 'Crew Member')),
    },
    {
        'id': 'science', 'name': 'Science & Environment', 'icon': '🔬', 'scope': '',
        'specs': (
            ('research', 'Scientific Research', ('Research Scientist', 'Research Assistant')),
            ('laboratory', 'Laboratory', ('Laboratory Technician', 'Laboratory Manager')),
            ('biotech', 'Biotechnology', ('Biotechnologist', 'Bioprocess Technician')),
            ('environmental', 'Environmental Science', ('Environmental Scientist', 'Environmental Consultant')),
            ('renewable', 'Renewable Energy', ('Renewable Energy Engineer', 'Solar Project Developer')),
            ('sustainability', 'Sustainability', ('Sustainability Manager', 'ESG Analyst')),
        ),
        'scenarios': ('Presenting research findings at a meeting', 'Explaining an experimental method to a colleague', 'Discussing unexpected results',
                      'Writing a short methods summary', 'Reporting an environmental survey to a client', 'Pitching a sustainability initiative',
                      'Coordinating lab work and scheduling equipment', 'Responding to reviewer comments'),
        'documents': ('lab report summary', 'abstract', 'methods description', 'environmental survey summary', 'sustainability report excerpt', 'grant application summary'),
        'pairs': (('Researcher', 'Supervisor'), ('Lab Technician', 'Lab Manager'), ('Environmental Consultant', 'Client'), ('Scientist', 'Journal Reviewer'), ('Sustainability Manager', 'Executive Team')),
    },
)

_FIELDS = ('scenarios', 'documents', 'pairs')


def _clean_text(value, limit):
    return re.sub(r'\s+', ' ', str(value if value is not None else '')).strip()[:limit]


def _extra_path():
    from system import config
    return Path(config.DATA_DIR) / 'career_catalog_extra.json'


def _load_extra():
    p = _extra_path()
    if not p.is_file():
        return []
    try:
        raw = json.loads(p.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    items = raw.get('industries') if isinstance(raw, dict) else raw
    return items if isinstance(items, list) else []


def _norm_industry(raw):
    if not isinstance(raw, dict):
        return None
    iid = _clean_text(raw.get('id'), 41).lower()
    name = _clean_text(raw.get('name'), 80)
    if not _ID.match(iid) or iid == CUSTOM_ID or not name:
        return None
    scope = raw.get('scope') if raw.get('scope') in SCOPES else ''
    specs = []
    for s in raw.get('specs') or []:
        if isinstance(s, dict):
            sid, sname, roles = s.get('id'), s.get('name'), s.get('roles')
        elif isinstance(s, (list, tuple)) and len(s) == 3:
            sid, sname, roles = s
        else:
            continue
        sid = _clean_text(sid, 41).lower()
        sname = _clean_text(sname, 80)
        roles = [_clean_text(r, 80) for r in (roles or []) if _clean_text(r, 80)]
        if _ID.match(sid) and sname and roles:
            specs.append((sid, sname, tuple(roles[:12])))
    if not specs:
        return None
    out = {'id': iid, 'name': name, 'icon': _clean_text(raw.get('icon'), 4) or '🧭', 'scope': scope, 'specs': tuple(specs[:24])}
    for f in _FIELDS:
        vals = raw.get(f) or []
        if f == 'pairs':
            out[f] = tuple((_clean_text(p[0], 60), _clean_text(p[1], 60)) for p in vals if isinstance(p, (list, tuple)) and len(p) == 2)[:8]
        else:
            out[f] = tuple(_clean_text(v, 120) for v in vals if _clean_text(v, 120))[:16]
    if len(out['scenarios']) < 4 or not out['documents'] or not out['pairs']:
        return None
    return out


def industries():
    base = {i['id']: i for i in INDUSTRIES}
    for raw in _load_extra():
        item = _norm_industry(raw)
        if item and item['id'] not in base:
            base[item['id']] = item
    return list(base.values())


def get_industry(industry_id):
    for i in industries():
        if i['id'] == industry_id:
            return i
    return None


def find_role(industry_id, spec_id, role):
    ind = get_industry(industry_id)
    if not ind:
        return None
    for sid, sname, roles in ind['specs']:
        if sid == spec_id and role in roles:
            return {'industry': ind, 'spec_id': sid, 'spec': sname, 'role': role}
    return None


def public(industry):
    return {'id': industry['id'], 'name': industry['name'], 'icon': industry['icon'], 'scope': industry['scope'],
            'specs': [{'id': s, 'name': n, 'roles': list(r)} for s, n, r in industry['specs']],
            'scenario_count': len(industry['scenarios'])}


def catalog_version():
    ids = ','.join(f"{i['id']}:{len(i['specs'])}" for i in industries())
    return f'{CATALOG_VERSION}.{_stable(ids)}'


def _stable(text):
    h = 5381
    for ch in text:
        h = ((h * 33) ^ ord(ch)) & 0xFFFFFFFF
    return h % 100000
